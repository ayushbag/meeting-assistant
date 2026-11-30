import { prisma } from '../client.js';

export const pingDatabase = () => prisma.$queryRaw`SELECT 1`;
