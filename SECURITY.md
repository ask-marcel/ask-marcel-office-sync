# Security

## Report a problem in private

Please do not open a public issue for a security problem. Use the private form of
GitHub: [report a security problem](https://github.com/ask-marcel/ask-marcel-office-sync/security/advisories/new).
You need a GitHub account. Only you and the maintainers can read the report.

Please write:

- what somebody could do with the problem
- the steps that show it, with invented data
- the version (`ask-marcel-office-sync --version`) and your system

Never put a token, a file of `~/.ask-marcel`, a real mail or a part of your `kb` folder in a report.

## Which version gets a repair

The newest release. Repairs go into a new release, not into an old one.

## Good to know

- The folder that this tool makes is a copy of your mail and files, with no encryption. A person who can open the
  folder can read them.
- Your sign-in is in the folder `~/.ask-marcel` on your computer. `ask-marcel-office-auth logout` removes it.
- Install only from the lines in the [README](README.md#start-in-three-steps). This tool is not on npm.
