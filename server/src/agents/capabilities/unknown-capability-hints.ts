const HINTS: Record<string, string> = {
    code_execute:
        'LENS does not run inline code. Write a .py or .js file with code_write_file, then run it with code_run_script using filePath.',
    code_execute_python:
        'LENS does not run inline Python. Write a .py file with code_write_file, then run it with code_run_script using filePath.',
    document_spreadsheet:
        'For spreadsheets, inspect files by writing a focused Python script with code_write_file and running it with code_run_script.',
    list_files:
        'Use list_shared_files for uploaded/shared files or code_list_directory for workspace directories.',
};

export function unknownCapabilityHint(name: string): string {
    return HINTS[name] ?? 'Use only the exact capability names in the current tool list.';
}

export function formatUnknownCapability(name: string): string {
    return `Unknown capability: ${name}. ${unknownCapabilityHint(name)}`;
}
