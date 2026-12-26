"""Name the files Pint would format, as GitHub annotations.

A job's log can only be read after signing in to GitHub; its annotations
show on the run's page, beside the file in a pull request, and in the API
for everyone. So a failed style check says which files to format without
anyone opening the log.

    python3 .github/scripts/annotate_pint.py pint-report.json
"""

import json
import os
import sys

# GitHub keeps ten annotations of each level per step.
MAX_FILES = 9


def data(text):
    """Escape a workflow-command message."""
    return text.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')


def prop(text):
    """Escape a workflow-command property (file, title)."""
    return data(text).replace(':', '%3A').replace(',', '%2C')


def main(path):
    if not os.path.exists(path):
        print('::error title=Code style::Pint wrote no report (%s). Look at the log.' % data(path))
        return

    root = os.getcwd().replace('\\', '/').rstrip('/') + '/'
    with open(path, encoding='utf-8') as f:
        names = [entry['name'].replace('\\', '/') for entry in json.load(f).get('files', [])]
    names = [name[len(root):] if name.startswith(root) else name for name in names]

    if not names:
        print('::error title=Code style::Pint failed without naming a file to format. Look at the log.')
        return
    for name in names[:MAX_FILES]:
        print('::error file=%s,title=Code style::Pint would format this file: run vendor/bin/pint and commit the result.' % prop(name))
    if len(names) > MAX_FILES:
        print('::error title=Code style::%d more files to format: run vendor/bin/pint.' % (len(names) - MAX_FILES))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'pint-report.json')
