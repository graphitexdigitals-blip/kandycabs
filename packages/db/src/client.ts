import { PrismaClient } from '@prisma/client';

const dbUrl =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.POSTGRES_URL ||
  process.env.DIRECT_URL;

const prismaClientSingleton = () => {
  let url = dbUrl;
  if (url && !url.includes('connection_limit')) {
    const separator = url.includes('?') ? '&' : '?';
    url = `${url}${separator}connection_limit=10&pool_timeout=30`;
  }
  return new PrismaClient({
    datasources: url ? { db: { url } } : undefined,
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
};

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof prismaClientSingleton> | undefined;
  prismaShutdownRegistered?: boolean;
};

export const prisma = globalForPrisma.prisma ?? prismaClientSingleton();

globalForPrisma.prisma = prisma;

if (typeof process !== 'undefined' && typeof process.on === 'function' && !globalForPrisma.prismaShutdownRegistered) {
  globalForPrisma.prismaShutdownRegistered = true;
  const gracefulDisconnect = async () => {
    try {
      await prisma.$disconnect();
    } catch {}
  };
  process.once('SIGTERM', gracefulDisconnect);
  process.once('SIGINT', gracefulDisconnect);
}

export default prisma;

