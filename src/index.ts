import { createServer } from './server.ts';

const app = createServer();

await app.listen({ port: 3002, host: '0.0.0.0' });
console.log(`Server is running on http://0.0.0.0:3002`);

//  curl \
//  -X POST \
//  -H 'Content-type: application/json' \
//  --data '{"question": "upper"}' \
//  localhost:3002/chat
