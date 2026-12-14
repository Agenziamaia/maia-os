# MAIA OS · signing page

https://agenziamaia.github.io/maia-os/

The page Giulio's phone uses to confirm orders for MAIA OS on his Mac. The Maia app (agenziamaia.com/app) shows his sessions
and hands each order here; this page shows the order, and on his tap Face ID (a passkey bound to this site, approved once on
the Mac's own screen) certifies a key that lives 30 minutes and signs it. The Mac checks the site, the passkey, the key and
the order before it runs anything. The Maia server only carries orders and results.

It lives here, apart from the Maia server, so that nobody with access to that server can change what this page shows or
signs. Keep it that way: GitHub Pages of any other repository of this account share this origin, so no other repository of
this account should publish Pages, and nobody else should get write access here.

No secrets, no build step: index.html, signer.js, signer.css.
