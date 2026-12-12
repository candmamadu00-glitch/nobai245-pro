import { prisma } from '../config/prisma';
import { importBissauFromOsm } from '../services/bissauOsmImportService';

async function main() {
  console.log('🌍 Iniciando sincronização geográfica de Bissau (OpenStreetMap -> PostgreSQL)...');
  const summary = await importBissauFromOsm();
  console.log('✅ Sincronização concluída com sucesso:', summary);
}

main()
  .catch((err) => {
    console.error('❌ Erro na importação OSM de Bissau:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
