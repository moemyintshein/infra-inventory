import { backfillDiscoveryAssets } from "../modules/discovery/backfill";
import { prisma } from "../lib/prisma";

async function main(): Promise<void> {
  const summary = await backfillDiscoveryAssets();
  console.log(
    `Backfill complete: ${summary.vmware} VMware asset link(s), ${summary.storage} storage asset link(s) across ${summary.integrations} integration(s).`,
  );
}

main()
  .catch((error) => {
    console.error("Backfill failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
