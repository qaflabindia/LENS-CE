---
name: db-workspace
description: >
  This skill should be used when the user asks to "create a table", "import a CSV into the database",
  "query my data", "set up a workspace table", "store data in postgres", "load audience list into database",
  "create a database table from CSV", "run a SQL query on my data", "import data for processing",
  "set up a tenant database", "create tables for the campaign", or "store uploaded data as a table".
version: 1.0.0
domain: data
policy: DB_WORKSPACE_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - validate_file
      - python_environment
      - code_write_file
      - code_run_script
      - log_event
      - heartbeat
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# DB Workspace Skill

## Purpose

Creates and manages a **tenant-scoped PostgreSQL workspace** for the current organisation.
Each tenant gets an isolated schema (`tenant_<orgId>`) inside the LENS database.
Use this skill to create tables, import CSV files as relational tables, run SELECT queries,
and produce structured outputs from tenant data.

**This skill never touches LENS system tables.** All operations are confined to the
`tenant_<orgId>` schema. Write operations (CREATE, INSERT, UPDATE) require explicit
confirmation in the task description; SELECT queries are always safe to run.

---

## Environment Setup

Before any DB work, call `python_environment` once with `action: "inspect"` to confirm
`psycopg2-binary` and `pandas` are available.

```json
python_environment({ "action": "inspect" })
```

If `psycopg2-binary` is missing:
```json
python_environment({ "action": "install", "packages": ["psycopg2-binary", "pandas"] })
```

The database connection string is available via the environment variable `LENS_DB_URL`.
The tenant schema name is `tenant_<orgId>` where `<orgId>` is the value of the
`LENS_ORG_ID` environment variable.

---

## Step 1 — Claim and Understand the Task

Call `claim_task`. Read the task description carefully.

Identify which operation is required:
| Operation | Trigger words |
|---|---|
| Create table | "create table", "set up table", "initialise table" |
| Import CSV | "import CSV", "load file", "upload as table", "CSV to table" |
| Query data | "query", "select", "list rows", "how many", "show me" |
| Full pipeline | "create + import", "load and query", "end-to-end" |

---

## Step 2 — Initialise the Tenant Schema

Always ensure the tenant schema exists before any table operation. Write and run this
script exactly once per session:

```python
# init_schema.py
import os, psycopg2

conn = psycopg2.connect(os.environ['LENS_DB_URL'])
conn.autocommit = True
cur = conn.cursor()
schema = f"tenant_{os.environ['LENS_ORG_ID']}"
cur.execute(f'CREATE SCHEMA IF NOT EXISTS "{schema}"')
cur.close()
conn.close()
print(f"Schema ready: {schema}")
```

```json
code_write_file({ "filePath": "init_schema.py", "content": "<script above>" })
code_run_script({ "filePath": "init_schema.py" })
```

If the schema already exists, the `IF NOT EXISTS` guard makes this idempotent.

---

## Step 3 — Create a Table

Write a Python script that creates the table inside the tenant schema.
Always use `CREATE TABLE IF NOT EXISTS` to be idempotent.
Derive column names and types from the task description or the CSV headers.

**Column type mapping:**
| Data | SQL type |
|---|---|
| Names, labels, short text | `TEXT` |
| Email addresses | `TEXT` |
| Numbers (counts, IDs) | `INTEGER` |
| Decimal / amounts | `NUMERIC` |
| Dates | `DATE` |
| Timestamps | `TIMESTAMPTZ` |
| True/false flags | `BOOLEAN` |

Example — create an `audience` table:
```python
# create_audience.py
import os, psycopg2

conn = psycopg2.connect(os.environ['LENS_DB_URL'])
conn.autocommit = True
cur = conn.cursor()
schema = f"tenant_{os.environ['LENS_ORG_ID']}"
cur.execute(f"""
    CREATE TABLE IF NOT EXISTS "{schema}".audience (
        id          SERIAL PRIMARY KEY,
        name        TEXT NOT NULL,
        email       TEXT NOT NULL UNIQUE,
        company     TEXT,
        role        TEXT,
        invited_at  TIMESTAMPTZ,
        sent        BOOLEAN DEFAULT FALSE,
        created_at  TIMESTAMPTZ DEFAULT NOW()
    )
""")
cur.close()
conn.close()
print("Table created: audience")
```

Log the result with `log_event` after the script succeeds.

---

## Step 4 — Import a CSV File as a Table

### 4a. Discover uploaded files
```json
list_shared_files({})
```

Identify the CSV file from the task description or by its extension.
If no CSV is found, call `hold_task` with:
`"No CSV file found in shared folder. Upload the file and re-delegate."`

### 4b. Read the file
```json
read_shared_file({ "fileId": "<file_id_from_list>" })
```

### 4c. Write and run the import script
Use `pandas` to read the CSV and `psycopg2` to bulk-insert via `execute_values`.
Always:
- Strip whitespace from column names and values
- Skip rows where the primary key column is empty
- Log how many rows were inserted vs skipped

```python
# import_audience.py
import os, io, psycopg2, pandas as pd
from psycopg2.extras import execute_values

# --- Replace CSV_CONTENT with the actual content read from shared file ---
CSV_CONTENT = """name,email,company,role
John Smith,john@acme.com,Acme Corp,CTO
Jane Doe,jane@beta.io,Beta Inc,VP Sales"""

df = pd.read_csv(io.StringIO(CSV_CONTENT))
df.columns = [c.strip().lower().replace(' ', '_') for c in df.columns]
df = df.dropna(subset=['email'])
df['email'] = df['email'].str.strip().str.lower()

conn = psycopg2.connect(os.environ['LENS_DB_URL'])
cur = conn.cursor()
schema = f"tenant_{os.environ['LENS_ORG_ID']}"

rows = [tuple(row) for row in df[['name','email','company','role']].itertuples(index=False)]
execute_values(cur, f"""
    INSERT INTO "{schema}".audience (name, email, company, role)
    VALUES %s
    ON CONFLICT (email) DO UPDATE SET
        name = EXCLUDED.name,
        company = EXCLUDED.company,
        role = EXCLUDED.role
""", rows)
conn.commit()
print(f"Inserted/updated {len(rows)} rows")
cur.close()
conn.close()
```

Replace `CSV_CONTENT` with the actual content returned from `read_shared_file`.
Adapt column names to match the actual CSV headers.

Log row count with `log_event`.

---

## Step 5 — Query Data

For any SELECT, write a minimal Python script. Never use UPDATE/DELETE/DROP unless
the task explicitly authorises a write operation.

```python
# query_audience.py
import os, json, psycopg2

conn = psycopg2.connect(os.environ['LENS_DB_URL'])
cur = conn.cursor()
schema = f"tenant_{os.environ['LENS_ORG_ID']}"
cur.execute(f'SELECT name, email, company, role FROM "{schema}".audience WHERE sent = FALSE')
rows = [{"name": r[0], "email": r[1], "company": r[2], "role": r[3]} for r in cur.fetchall()]
cur.close()
conn.close()
print(json.dumps(rows, indent=2))
```

Capture the printed JSON as the query result. Pass it to the next step or include it
in the submission evidence.

---

## Step 6 — Submit

Call `submit_task` with:
- `actualQty` = number of rows created / imported / queried
- `narration` = what was done (table name, row count, operation)
- `output` = JSON summary of the result

---

## Error Handling

| Error | Action |
|---|---|
| `psycopg2.OperationalError` — connection refused | `hold_task` — DB may be unrestarting |
| `LENS_DB_URL` not set | `hold_task` — environment not configured |
| CSV has no email column | `hold_task` — ask for correct file |
| Duplicate key on import | Use `ON CONFLICT` — always upsert, never fail |
| Table does not exist on query | Run Step 2 + Step 3 first |

---

## Safety Rules

1. Always use parameterised queries or `execute_values` — never f-string user data into SQL.
2. Never DROP, TRUNCATE, or ALTER a table without explicit task instruction.
3. Always prefix table names with the tenant schema — never use bare table names.
4. Do not read from any schema other than `tenant_<orgId>` and `public`.
5. Submit only after confirming the script ran without error output.
