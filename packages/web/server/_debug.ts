console.log('start');
import Fastify from 'fastify';
console.log('imported fastify');
const app = Fastify({ logger: false });
console.log('app built');
process.exit(0);
