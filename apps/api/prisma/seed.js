import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seed is applied on first register (permissions, FY, roles, tax rates).");
}

main()
  .finally(() => prisma.$disconnect());
