/**
 * One-off: moves delivery partners' Aadhaar / licence photos that are still stored in the
 * database (base64 data URLs) into the private "kyc-docs" bucket of Supabase Storage, and
 * leaves only a storage reference in the row. See src/common/storage/kyc-storage.ts.
 *
 * Dry run (reads only, changes nothing):
 *   node --env-file=.env -r ts-node/register prisma/migrate-kyc-docs.ts
 * Move them for real:
 *   node --env-file=.env -r ts-node/register prisma/migrate-kyc-docs.ts --apply
 *
 * Safe to re-run: rows already moved are skipped. A row is updated only after both of
 * its photos uploaded, so a failure leaves that row exactly as it was.
 */
import { PrismaClient } from '@prisma/client';
import { isKycStorageRef, kycStorageConfigured, storeKycImage } from '../src/common/storage/kyc-storage';

async function main() {
  const apply = process.argv.includes('--apply');
  if (!kycStorageConfigured()) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');

  const prisma = new PrismaClient();
  try {
    const profiles = await prisma.deliveryProfile.findMany({
      where: { OR: [{ aadhaarImage: { startsWith: 'data:' } }, { licenseImage: { startsWith: 'data:' } }] },
      select: { userId: true, aadhaarImage: true, licenseImage: true },
    });
    console.log(`${profiles.length} delivery profile(s) still keep KYC photos in the database.`);
    if (!apply) {
      console.log('Dry run — nothing changed. Re-run with --apply to move them.');
      return;
    }

    let moved = 0;
    for (const p of profiles) {
      try {
        const aadhaarImage = isKycStorageRef(p.aadhaarImage) ? p.aadhaarImage : await storeKycImage(p.aadhaarImage, 'delivery');
        const licenseImage = isKycStorageRef(p.licenseImage) ? p.licenseImage : await storeKycImage(p.licenseImage, 'delivery');
        await prisma.deliveryProfile.update({ where: { userId: p.userId }, data: { aadhaarImage, licenseImage } });
        moved += 1;
      } catch (err) {
        console.error(`Skipped ${p.userId}: ${(err as Error).message}`);
      }
    }
    console.log(`Moved ${moved} of ${profiles.length}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
