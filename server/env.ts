import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Load simple .env file if present (zero external dotenv dep)
function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const isProd = process.env.NODE_ENV === 'production';

function getSecret(name: string, devFallback: string): string {
  const v = process.env[name];
  if (v && v.length >= 32) return v;
  if (isProd) {
    throw new Error(`CRITICAL: Environment variable ${name} must be set (>= 32 chars) in production.`);
  }
  // Stable dev-only fallback derived deterministically so local restarts keep QR codes valid
  return crypto.createHash('sha256').update(`dev-only:${name}:${devFallback}`).digest('hex');
}

export const env = {
  isProd,
  port: Number(process.env.PORT || 8787),
  appOrigin: process.env.APP_ORIGIN || 'http://localhost:5173',
  databasePath: process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data', 'restroboom.sqlite'),
  qrSigningSecret: getSecret('QR_SIGNING_SECRET', 'restroboom-qr-local'),
  sessionSecret: getSecret('SESSION_SECRET', 'restroboom-session-local'),
  mfaEncryptionKey: getSecret('MFA_ENCRYPTION_KEY', 'restroboom-mfa-local'),
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  enableDemoSeed: process.env.ENABLE_DEMO_SEED ? process.env.ENABLE_DEMO_SEED === 'true' : !isProd,
};
