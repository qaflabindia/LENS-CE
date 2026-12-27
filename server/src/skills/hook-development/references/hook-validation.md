# Hook Validation and Testing

## Validate Hook JSON Output

Run a handler with a test payload and check the output:

```bash
# Test a PreToolUse handler
echo '{"tool_name":"Bash","tool_input":{"command":"ls -la"},"session_id":"test"}' \
  | ./hooks/block-destructive.sh \
  | jq .

# Test with a dangerous command
echo '{"tool_name":"Bash","tool_input":{"command":"rm -rf /"},"session_id":"test"}' \
  | ./hooks/block-destructive.sh \
  | jq .
```

Expected outputs:
- Safe command: `{"allow":true}`
- Dangerous command: `{"block":true,"reason":"..."}`

## Validate Handler is Executable

```bash
#!/usr/bin/env bash
PLUGIN_DIR="${1:-.}"
echo "Checking hooks in: $PLUGIN_DIR"

find "$PLUGIN_DIR/hooks" -type f \( -name "*.sh" -o -name "*.py" -o -name "*.js" \) | while read -r f; do
  if [[ -x "$f" ]]; then
    echo "OK (executable): $f"
  else
    echo "FAIL (not executable): $f — run: chmod +x $f"
  fi
done
```

## Validate Hook Response Schema

```bash
#!/usr/bin/env bash
# Validate that a hook's JSON output matches expected shapes

validate_pre_tool_response() {
  local response="$1"
  # Must have either "allow" or "block" key
  has_allow=$(echo "$response" | jq 'has("allow")')
  has_block=$(echo "$response" | jq 'has("block")')
  
  if [[ "$has_allow" == "true" ]] || [[ "$has_block" == "true" ]]; then
    echo "VALID PreToolUse response"
  else
    echo "INVALID: PreToolUse response must have 'allow' or 'block' key"
    return 1
  fi
}

validate_post_tool_response() {
  local response="$1"
  has_continue=$(echo "$response" | jq 'has("continue")')
  if [[ "$has_continue" == "true" ]]; then
    echo "VALID PostToolUse response"
  else
    echo "INVALID: PostToolUse response must have 'continue' key"
    return 1
  fi
}
```

## Performance Test

```bash
#!/usr/bin/env bash
# Measure hook latency — PreToolUse hooks must complete under 500ms

HANDLER="${1:?Usage: ./perf-test.sh <handler-path>}"
PAYLOAD='{"tool_name":"Bash","tool_input":{"command":"echo hello"},"session_id":"perf-test"}'

start=$(date +%s%N)
echo "$PAYLOAD" | "$HANDLER" > /dev/null
end=$(date +%s%N)
ms=$(( (end - start) / 1000000 ))

echo "Latency: ${ms}ms"
if [[ $ms -gt 500 ]]; then
  echo "WARNING: hook exceeds 500ms target"
fi
```
