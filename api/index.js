import { handle } from '../server/index.js';

export default async function handler(req, res) {
  return handle(req, res);
}
