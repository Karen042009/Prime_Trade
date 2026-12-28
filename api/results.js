import {put, list, get} from '@vercel/blob';
import {randomUUID, timingSafeEqual} from 'node:crypto';
import {validPlan} from '../karen/ledger.js';

const prefix = 'results/';
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) return res.status(415).end();
      const plan = req.body;
      if (!validPlan(plan) || !plan.name.trim() || !plan.actual.some(value => value !== null)) {
        return res.status(400).json({error: 'Проверьте имя и результаты.'});
      }
      const {amount, rate, actual, completed} = plan;
      const savedAt = new Date().toISOString();
      const record = {version: 1, name: plan.name.trim(), amount, rate, actual, completed, savedAt};
      await put(prefix + savedAt.replaceAll(':', '-') + '-' + randomUUID() + '.json', JSON.stringify(record), {
        access: 'private', contentType: 'application/json'
      });
      return res.status(201).json({savedAt});
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).end();
    }
    const key = process.env.RESULTS_ADMIN_KEY;
    if (!key) return res.status(503).json({error: 'Для просмотра настройте ключ администратора.'});
    const auth = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer ' + key);
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return res.status(401).json({error: 'Неверный ключ.'});
    const page = await list({prefix, limit: 20, cursor: req.query.cursor || undefined});
    const records = await Promise.all(page.blobs.map(async blob => {
      const file = await get(blob.pathname, {access: 'private'});
      if (!file?.stream) throw new Error('Missing file');
      return new Response(file.stream).json();
    }));
    return res.status(200).json({records, cursor: page.hasMore ? page.cursor : null});
  } catch {
    return res.status(503).json({error: 'Общее хранилище недоступно. Повторите позже.'});
  }
}
