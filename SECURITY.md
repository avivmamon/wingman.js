# Security

wingman.js runs new code in a page by design, and starts the `dev` script of the folder you start it in. It is for one computer and one developer.

What it promises:

- It listens on 127.0.0.1 and refuses other host names and origins.
- It takes only a game on the same computer.
- It serves nothing outside the game's folder, and no hidden files.
- It sends nothing anywhere. It has no statistics.

Found a way around one of these? Please use **Report a vulnerability** in this repository's Security tab, not a public issue. Say how to repeat it and which version you have.
