# Oryns CleanPost

**Know if a post will get the AI label before you publish it.**

[Open the page](https://marden-melo.github.io/oryns-cleanpost/) · [Em português](README.md)

Many programs write in the file that they used AI, sometimes for a small retouch. Instagram and other networks read that mark and add the label on their own. CleanPost reads the file first and shows the AI signals, the program that wrote them, what to disclose on eight networks (with sources), how to fix a wrong mark at its origin, and the private data in the file.

It reads JPG, PNG, WebP, HEIC, AVIF, MP4 and MOV. The page, the Mac app and the command read files on your computer. The interface is in Brazilian Portuguese.

> **It does not hide the use of AI.** Cleaning removes private data and keeps what the file says about AI. A file with a C2PA credential is never changed.

```bash
npm install -g https://github.com/marden-melo/oryns-cleanpost/releases/latest/download/oryns-cleanpost.tgz
cleanpost photo.jpg
```

- **HTTP API:** `cleanpost servir`, described at `/openapi.json`. Set `CLEANPOST_CHAVE` to require a key.
- **Docker:** `ghcr.io/marden-melo/oryns-cleanpost`
- **n8n:** see [the node](packages/n8n-nodes-oryns-cleanpost).
- **Make:** see [the app definition](integrations/make).
- **Library:** `import { check } from 'oryns-cleanpost'`

It cannot see invisible marks such as SynthID, or each network's own detection. When it finds nothing it says so, and does not claim that the image is real.

[MIT](LICENSE). Not affiliated with the networks it mentions.
