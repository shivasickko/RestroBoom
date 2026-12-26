import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { writeAuditLog } from '../audit.js';
import { generateId, hashSecret } from '../crypto.js';
import { getDb } from '../db.js';

/**
 * Safe CLI script to create or rotate a production Super-Admin account.
 * Usage:
 *   SUPER_ADMIN_EMAIL=you@yourdomain.com SUPER_ADMIN_PASSWORD='strong-password' npm run create-admin
 *   or run interactively: npm run create-admin
 */
async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const email = (process.env.SUPER_ADMIN_EMAIL || (await rl.question('Super-Admin email: '))).trim().toLowerCase();
    const name = (process.env.SUPER_ADMIN_NAME || (await rl.question('Full name [Platform Owner]: '))).trim() || 'Platform Owner';
    let password = process.env.SUPER_ADMIN_PASSWORD || '';
    if (!password) {
      const input = await rl.question('Password (leave blank to auto-generate strong 24-char password): ');
      password = input.trim() || crypto.randomBytes(18).toString('base64url');
      if (!input.trim()) {
        console.log(`\n🔑 Generated strong password (save this in your password manager NOW):\n   ${password}\n`);
      }
    }
    if (password.length < 12) {
      console.error('Error: Super-Admin password must be at least 12 characters.');
      process.exit(1);
    }

    const db = getDb();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email) as { id: string } | undefined;
    if (existing) {
      db.prepare(`UPDATE users SET password_hash = ?, role = 'super_admin', active = 1, failed_login_attempts = 0, locked_until = NULL WHERE id = ?`).run(
        hashSecret(password),
        existing.id
      );
      console.log(`✅ Updated existing user "${email}" to super_admin with new password.`);
    } else {
      const id = generateId('usr');
      db.prepare(`
        INSERT INTO users (id, restaurant_id, email, name, role, password_hash)
        VALUES (?, NULL, ?, ?, 'super_admin', ?)
      `).run(id, email, name, hashSecret(password));
      writeAuditLog({
        actorUserId: id,
        actorName: name,
        actorRole: 'super_admin',
        action: 'SUPER_ADMIN_CREATED_CLI',
        entityType: 'user',
        entityId: id,
        metadata: { email },
      });
      console.log(`✅ Created Super-Admin "${email}" (${id}). Sign in and enable MFA (TOTP) immediately.`);
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
