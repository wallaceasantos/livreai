import bcrypt from 'bcryptjs';
import { prisma } from '../server/db.ts';
import { DEFAULT_MODELS, DEFAULT_SYSTEM_PROMPT } from '../src/shared/catalog.ts';

const ADMIN_EMAIL = 'admin@livreai.com.br';
const ADMIN_PASSWORD = process.env['ADMIN_PASSCODE']?.trim() || 'S100cem%';
const ADMIN_PASSWORD_HASH = bcrypt.hashSync(ADMIN_PASSWORD, 10);

async function seedSystemConfig(): Promise<void> {
  await prisma.systemConfig.upsert({
    where: { id: 'global' },
    update: {},
    create: {
      id: 'global',
      aimlApiKeyOverride: null,
      contextWindowSize: 12,
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      modelsConfigJson: DEFAULT_MODELS as unknown as object,
      usdToBrlRate: 5.8,
    },
  });
}

async function ensureAdminAccount(): Promise<void> {
  const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });
  if (existing) {
    console.log(`[seed] Administrador já existe (${ADMIN_EMAIL}); mantendo dados atuais.`);
    return;
  }

  await prisma.user.create({
    data: {
      id: 'usr_admin_founder',
      email: ADMIN_EMAIL,
      name: 'Administrador LivreAI',
      passwordHash: ADMIN_PASSWORD_HASH,
      role: 'ADMIN',
      status: 'ACTIVE',
      plan: 'VIP',
      messageCredits: 5000,
      monthlyLimit: 5000,
      ergoUsedThisMonth: 0,
      emailVerified: true,
    },
  });
  console.log(`[seed] Administrador criado (${ADMIN_EMAIL}).`);
}

async function main(): Promise<void> {
  await seedSystemConfig();
  await ensureAdminAccount();
}

main()
  .catch((err) => {
    console.error('[seed] Erro ao popular o banco:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
