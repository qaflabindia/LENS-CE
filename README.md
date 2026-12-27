# LENS Community Edition

[![Licence: CC BY-NC 4.0](https://img.shields.io/badge/Licence-CC%20BY--NC%204.0-lightgrey.svg)](LICENSE)

Welcome, scholars and researchers.

LENS is a workspace where people and AI agents share the same tasks under the same rules. One party does the work, a different one checks it, and LENS records each step. You can use it to study how people supervise AI agents, with a working system in front of you.

**Try this first:** create a task with two workflow steps, one for a Doer and one for a Reviewer. Do the work as the Doer, then approve it as the Reviewer. You don't need an AI key for that.

![The LENS Audit Queue, listing sample tasks that wait for a reviewer, with who did each one](client/public/help/screenshots/audit-queue.webp)

*The Audit Queue, filled with sample data.*

LENS is free for non-commercial use. See [Licence](#licence).

## What you can do with it

- Follow a task from request to work to review.
- Compare three ways of working with agents: Manual, Supervised and Autonomous.
- Read and edit the plain-text skills that guide the agents, in `server/src/skills/`.
- Read the ideas behind it in the [LENS white paper](docs/LENS_WhitePaper.md).

## Getting started

### What you need

- A computer with 8 GB of memory and 20 GB of free disk space. 16 GB and 40 GB are better.
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), running, with at least 6 GB of memory.
- Git, Python 3.10 or later, and Node.js 20 or later.
- Ports 3000, 5173, 5433 and 6379 free.

The commands are for macOS or Linux. On Windows, use WSL 2. We have not tested Windows.

### Install

1. Get the code:

   ```bash
   git clone https://github.com/qaflabindia/LENS-CE.git
   cd LENS-CE
   ```

2. Create your settings file, `.env`, with new random secrets:

   ```bash
   PYTHONPATH=python python3 -m lens_agent bootstrap
   bash scripts/ensure-lixedin-secrets.sh
   ```

   This also creates a small placeholder file in an `agentic-ledger` folder next to `LENS-CE`. Docker needs it.

3. Create the main admin password. It is shown once, so save it:

   ```bash
   node scripts/create-admin-password.mjs
   ```

4. Build and start LENS. The first build downloads several gigabytes and can take a while:

   ```bash
   docker compose up --build -d --wait postgres redis kafka api client
   ```

5. Add the sample workspace and its users. This prints a password for each user once, so save them:

   ```bash
   docker compose exec api npx tsx prisma/seed.ts
   ```

### First use

Open <http://localhost:5173> and sign in as `admin@lens.com` with the password from step 5. You should see the dashboard. The sample users `doer@lens.com`, `reviewer@lens.com` and `client@lens.com` have their own passwords from the same step.

Then follow one task all the way through:

1. As `admin@lens.com`, create a task and assign it to the Doer.
2. Add two workflow steps to it: one for the Doer to do the work, and one for the Reviewer to review it. Confirm the workflow. A task can't start without steps.
3. As `doer@lens.com`, start the task and complete the first step. It moves to the Audit Queue.
4. As `reviewer@lens.com`, complete the review.
5. As the Doer again, submit the final result. The task is now Completed.

To stop LENS, run `docker compose down`. Your data is kept. To start it again, repeat step 4.

### Set up an AI key (optional)

You need a model only when you want agents to do work. LENS supports Anthropic, OpenAI, OpenRouter, Hugging Face, Groq, Together, Google AI and Ollama. Sign in as an admin and open the Admin page and add the provider and key under **Provider Configuration**. LENS stores the key encrypted. Paid providers charge you for what your agents use.

Never put a real key in a file you share. Git ignores `.env`.

### Common problems

- **"required local ports are already in use":** stop the other program that uses the port, then run the command again.
- **"Docker is installed but the daemon is not reachable":** start Docker Desktop and wait until it is ready.
- **Step 5 prints "LixedinOutbox … failed":** ignore it. Lixedin is an optional extra that this set-up doesn't start. Look for "Seeding complete!" at the end.
- **The build stops or runs out of space:** free some disk space, or raise Docker's memory limit, then repeat step 4.
- **You lost the main admin password:** run `node scripts/create-admin-password.mjs --replace`, then repeat steps 4 and 5.

More options, including Google Cloud and the Lixedin exchange, are in the [reference](docs/REFERENCE.md).

## Limits

- The public version allows one organisation and ten active people. Built-in agents do not count.
- The public version uses a mock ledger. It does not write to a real blockchain unless you set up Hyperledger Fabric yourself.
- AI agents make mistakes. Check their work, and don't use LENS on its own for decisions that affect people.
- LENS has not had an independent security review that we can point to. Don't put sensitive or personal research data in it without your own review.
- The default database password is public. Run LENS on your own computer, not on the open internet, unless you change it.

## How to cite

Please cite LENS if it helps your work. GitHub's "Cite this repository" button uses [CITATION.cff](CITATION.cff).

> QAF Lab India. *LENS Community Edition: Agentic Command Center for Human-Agent Work* [Computer software]. https://github.com/qaflabindia/LENS-CE

There is no numbered release yet, so add the commit ID you used and the date you downloaded it.

## Licence

LENS is free for non-commercial use. QAF Lab India's own work is licensed under [Creative Commons Attribution-NonCommercial 4.0 International](https://creativecommons.org/licenses/by-nc/4.0/) (CC BY-NC 4.0). The full text is in [LICENSE](LICENSE).

If you share LENS or something you made from it, give credit to QAF Lab India, link to the licence, and say what you changed. Research is not automatically non-commercial, so check how you plan to use it. For commercial use, contact qaflabindia@gigkri.com.

Some skills and the `evolution/` folder include other people's work under the MIT licence. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Help

Open an [issue](https://github.com/qaflabindia/LENS-CE/issues) or email qaflabindia@gigkri.com. Please don't put passwords or keys in an issue.
