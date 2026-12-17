# mc0de-backup-studio 1.0.0

Plan or create one uncompressed POSIX ustar backup.

Requires Node.js 18 or later. MIT. Run npm test in the extracted source directory.

    mc0de-backup-studio ROOT --archive PATH [--apply] [--max-total BYTES] [--stream-timeout SECONDS] [--json] [--quiet] [--output PATH]
    mc0de-backup-studio --help
    mc0de-backup-studio --version

Example from the extracted folder

    node mc0de-backup-studio.cjs ./photos --archive ./photos.tar --apply --output ./backup.json

Use spaces between arguments. Quote paths with spaces. Prefix relative paths beginning with a dash with ./.
--quiet keeps final results. --json emits one object. --output requires a fresh path with an existing parent and creates JSON exclusively. Never use an existing file. A failed write can leave a partial file.

Exit 0 means complete without findings. Exit 2 indicates findings or incomplete coverage. Exit 1 indicates invalid arguments, fatal input or output failure. Check complete before interpreting an empty result. Numeric IDs preserve privacy at the cost of direct identification and can change between runs. Reports disclose counts and classifications. Keep reports and shell history private.


## Protect the archive

The archive contains original relative names and every included byte. It may contain sensitive data including credentials. It is unencrypted. Store securely and avoid sharing it. Omit --apply to check planned file and payload counts without creating an archive. Both output paths must be new, separate and outside ROOT. Only an explicit JSON report may be created after incomplete preflight. No finding IDs are defined. Incomplete means coverage was lost.

Paths use original UTF-8 bytes, at most 255 including slashes. Names exceeding 100 bytes require a slash with a prefix up to 155 bytes and a suffix up to 100. Unsafe or unrepresentable paths prevent archive creation. Entries use mode 0600 and zero uid, gid and timestamp. Each payload may contain up to 8589934591 bytes. --max-total defaults to 10737418240 payload bytes excluding headers and padding and accepts 1048576 through 1099511627776.

The 60-second preflight deadline ends before writing. --stream-timeout accepts integer seconds 60 through 86400, default 3600. One deadline covers opening through finalization, including headers and padding. Reads use at most 1 MiB. OS calls may finish after the deadline. A failed action stops without removing partial archives. Check completed before using an archive. No restore, compression, scheduling, encryption or baseline management.

Local scans use bounded directory iteration where traversal is needed. Limits are 10,000 entries, depth 20 and 60 seconds. Links, unreadable relevant entries or detected changes can make a scan incomplete. Recursive scans skip .git and node_modules unless explicitly required. Git ignore files do not control scanning. Use stable local inputs. Identity and containment checks cannot prevent every hostile concurrent filesystem change.


## Links

- Website: [mc0de.com](https://mc0de.com/)
- Source code: [github.com/ximoex/mc0de-backup-studio](https://github.com/ximoex/mc0de-backup-studio)
- npm: [npmjs.com/package/mc0de-backup-studio](https://www.npmjs.com/package/mc0de-backup-studio)

© 2026 mC0de. Released under the MIT License.
