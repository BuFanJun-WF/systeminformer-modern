// Inspects the running app's WebView2 page over the Chrome DevTools Protocol.
// Start the app with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222,
// then:  node scripts/cdp.mjs 9222 eval "document.documentElement.className"
//        node scripts/cdp.mjs 9222 shot window.png
//        node scripts/cdp.mjs 9222 console 5   (console output and errors for 5 s)
// Development helper; needs no packages (Node 22+).
import { writeFileSync } from 'node:fs'

const [port, command, argument] = process.argv.slice(2)

if (!port || !command) {
  console.error('usage: node scripts/cdp.mjs <port> eval "<expression>" | shot <file.png>')
  process.exit(2)
}

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = targets.find((target) => target.type === 'page')

if (!page) {
  console.error('no page target; is the app running with the remote debugging port?')
  process.exit(1)
}

const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve) => (socket.onopen = resolve))

let nextId = 0
const pending = new Map()
socket.onmessage = (event) => {
  const message = JSON.parse(event.data)
  const resolve = pending.get(message.id)
  if (resolve) {
    pending.delete(message.id)
    resolve(message)
  }
}

const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++nextId
    pending.set(id, resolve)
    socket.send(JSON.stringify({ id, method, params }))
  })

if (command === 'eval') {
  const reply = await send('Runtime.evaluate', { expression: argument, returnByValue: true, awaitPromise: true })
  console.log(JSON.stringify(reply.result?.result?.value ?? reply, null, 2))
} else if (command === 'console') {
  // Prints console output and uncaught errors for a few seconds. Enabling the
  // Runtime domain replays earlier messages, so only those produced after this
  // point in time are reported.
  const startedAt = Date.now() / 1000
  const entries = []
  const collect = (event) => {
    const message = JSON.parse(event.data)
    let timestamp
    let text

    if (message.method === 'Runtime.consoleAPICalled') {
      timestamp = message.params.timestamp
      text = `[${message.params.type}] ` + message.params.args.map((arg) => arg.value ?? arg.description).join(' ')
    } else if (message.method === 'Runtime.exceptionThrown') {
      timestamp = message.params.exceptionDetails.timestamp
      text = '[exception] ' + (message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    } else if (message.method === 'Log.entryAdded') {
      timestamp = message.params.entry.timestamp
      text = `[${message.params.entry.level}] ${message.params.entry.text}`
    } else {
      return
    }

    if (timestamp === undefined || timestamp >= startedAt - 0.05) entries.push(text)
  }
  socket.addEventListener('message', collect)
  // Replayed messages carry the time of replay, so clear the buffer instead of
  // filtering by time: whatever shows up now was produced during this window.
  await send('Runtime.discardConsoleEntries')
  await send('Runtime.enable')
  await send('Log.enable')
  await new Promise((resolve) => setTimeout(resolve, Number(argument) * 1000))
  socket.removeEventListener('message', collect)
  console.log(entries.length ? entries.join('\n') : '(no console output)')
} else if (command === 'shot') {
  const reply = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(argument, Buffer.from(reply.result.data, 'base64'))
  console.log(`wrote ${argument}`)
} else {
  console.error(`unknown command: ${command}`)
}

socket.close()
