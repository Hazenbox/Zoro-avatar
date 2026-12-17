# Security

Zoro draws in the browser, makes no network requests of its own (only the sound files you choose to give it) and records nothing, so its surface is small. The playground adds one endpoint, `api/stats`, which keeps view and reaction counts; to count each visitor once it keeps a salted one-way hash of their address and browser, never the address itself. If you find a problem anyway (for example, a look or link that makes the playground run code it should not), please report it privately.

## Reporting

Use **[Report a vulnerability](https://github.com/Hazenbox/Zoro-avatar/security/advisories/new)** on the repository's Security tab. Please do not open a public issue for it.

You will get a reply within a week. Once a fix is out, you will be credited in the release notes unless you would rather not be.

## Supported versions

The latest release receives fixes. Before 1.0, that is the newest `0.x` version.
