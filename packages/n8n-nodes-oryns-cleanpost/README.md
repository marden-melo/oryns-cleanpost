# n8n-nodes-oryns-cleanpost

An [n8n](https://n8n.io) node that reads the AI signals in a photo or video and tells you what to
disclose on each social network, before you publish.

It does not hide the use of AI. Removing private data keeps everything the file says about AI.

## Install

On your own n8n server, install it in the nodes folder and restart n8n:

```bash
mkdir -p ~/.n8n/nodes && npm install --prefix ~/.n8n/nodes https://github.com/marden-melo/oryns-cleanpost/releases/latest/download/n8n-nodes-oryns-cleanpost.tgz
```

## Credentials

The node needs a CleanPost API. Run your own:

```bash
docker run -p 4170:4170 -e CLEANPOST_CHAVE=change-this-key ghcr.io/marden-melo/oryns-cleanpost
```

Use `http://localhost:4170` as the server address. If n8n runs in Docker, use the address of the
computer that runs the API. The API key is the value of `CLEANPOST_CHAVE`.

## Operations

- **Check**: returns the AI signals, the expected label and the disclosure for each network. The file
  passes through, so the next node can publish it.
- **Remove Private Data**: takes out location, device, author, dates and prompt.

## Use the answer

Send posts that need a person to a review step:

```
{{ $json.needsReview }}
```

Fill the Instagram field `is_ai_generated`:

```
{{ $json.networks.instagram.value }}
```

## Compatibility

Tested against the CleanPost API with `n8n-workflow` 3.7. Not yet tested inside every n8n version.

## License

MIT
