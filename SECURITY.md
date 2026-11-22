# Security

Railplan runs entirely in the browser and keeps projects in the browser's own storage. The one
part that talks to anything else is the optional Central Station bridge (`bridge/cs-bridge.mjs`),
which runs on your own computer and passes messages between the app and a Märklin Central Station
on your home network.

If you find a security problem, please do not open a public issue: write to the maintainers at
TODO-contact-address (set this before publishing), or use GitHub's private vulnerability
reporting on the repository. We will reply within two weeks.
