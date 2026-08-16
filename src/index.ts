import { createServer } from "./server.ts";

const app = createServer()

await app.listen({ port: 3002, host: '0.0.0.0'})
console.log('server running at 3002')

// curl localhost:3002/chat --data '{"question": "uppercase this"}' -H "Content-type: application/json"