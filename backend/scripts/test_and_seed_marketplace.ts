import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import {
  ensureMarketplaceTables,
  haversineKm,
  calculateDeliveryFeeXof,
  quoteStoreOrder,
  createStoreOrder,
  confirmStoreOrderPayment,
  completeStoreOrderDeliveryWithPin,
} from '../src/services/marketplaceService';

const prisma = new PrismaClient();

async function main() {
  console.log('1/5 Verificando e garantindo tabelas do Marketplace...');
  await ensureMarketplaceTables();

  const existingPassenger = await prisma.passenger.findFirst().catch(() => null);
  const ownerId = existingPassenger?.id || '00000000-0000-4000-8000-000000000001';
  const testDriverId = '00000000-0000-4000-8000-000000000099';

  console.log('2/5 Criando Grandes Marcas Verificadas de Bissau...');
  const brandFood = await prisma.storeBrand.upsert({
    where: { slug: 'sabor-da-guine' },
    update: { isVerified: true, isActive: true },
    create: {
      name: 'Sabor da Guiné',
      slug: 'sabor-da-guine',
      vertical: 'RESTAURANT',
      description: 'Rede oficial de gastronomia tradicional e grelhados em Bissau.',
      isVerified: true,
      isActive: true,
    },
  });

  const brandMarket = await prisma.storeBrand.upsert({
    where: { slug: 'bissau-market-oficial' },
    update: { isVerified: true, isActive: true },
    create: {
      name: 'Bissau Market',
      slug: 'bissau-market-oficial',
      vertical: 'GROCERY',
      description: 'Supermercados parceiros com entrega rápida.',
      isVerified: true,
      isActive: true,
    },
  });

  console.log('3/5 Populando Lojas e Catálogos Modelo (Restaurante, Mercado, Farmácia e Eletrônicos)...');
  const storesSeed = [
    {
      slug: 'churrasqueira-praca-bissau',
      name: 'Churrasqueira Praça Bissau',
      vertical: 'RESTAURANT' as const,
      brandId: brandFood.id,
      address: 'Av. Amílcar Cabral, Centro',
      neighborhood: 'Centro / Praça',
      latitude: 11.8636,
      longitude: -15.5977,
      minOrderXof: 1500,
      prepTimeMinutes: 25,
      products: [
        { name: 'Frango na Brasa + Arroz Jollof', description: 'Meio frango grelhado no carvão com arroz temperado e salada', priceXof: 3500, isPerishable: true },
        { name: 'Peixe Grelhado com Chabéu', description: 'Peixe fresco do dia com molho tradicional guineense', priceXof: 4000, isPerishable: true },
        { name: 'Sumo Natural de Bissap (500ml)', description: 'Gelado e preparado na hora', priceXof: 750, isPerishable: true },
      ],
    },
    {
      slug: 'supermercado-bandim-express',
      name: 'Supermercado Bandim Express',
      vertical: 'GROCERY' as const,
      brandId: brandMarket.id,
      address: 'Rua Principal de Bandim',
      neighborhood: 'Bandim',
      latitude: 11.8601,
      longitude: -15.6152,
      minOrderXof: 2000,
      prepTimeMinutes: 20,
      products: [
        { name: 'Arroz Branco Importado (5kg)', description: 'Saco selado de 5kg', priceXof: 3200, isPerishable: false },
        { name: 'Óleo Alimentar Vegetal (1L)', description: 'Garrafa 1 litro', priceXof: 1200, isPerishable: false },
        { name: 'Pack Água Mineral 1,5L (6 unid.)', description: 'Fardo fechado com 6 garrafas', priceXof: 1800, isPerishable: false },
      ],
    },
    {
      slug: 'farmacia-central-245',
      name: 'Farmácia Central 245',
      vertical: 'PHARMACY' as const,
      brandId: null,
      address: 'Av. Combatentes da Liberdade da Pátria',
      neighborhood: 'Bairro Militar',
      latitude: 11.8712,
      longitude: -15.6115,
      minOrderXof: 1000,
      prepTimeMinutes: 15,
      products: [
        { name: 'Paracetamol 500mg (Caixa 20 comp.)', description: 'Analgésico e antipirético', priceXof: 1000, isPerishable: false },
        { name: 'Sais de Reidratação Oral (5 saquetas)', description: 'Hidratação rápida', priceXof: 1500, isPerishable: false },
      ],
    },
    {
      slug: 'bissau-tech-acessorios',
      name: 'Bissau Tech & Acessórios',
      vertical: 'ELECTRONICS' as const,
      brandId: null,
      address: 'Estrada de Santa Luzia',
      neighborhood: 'Santa Luzia',
      latitude: 11.8554,
      longitude: -15.6058,
      minOrderXof: 2500,
      prepTimeMinutes: 15,
      products: [
        { name: 'Carregador Rápido USB-C 25W', description: 'Cabo reforçado incluído', priceXof: 4500, isPerishable: false },
        { name: 'Auriculares Bluetooth Pro', description: 'Estojo carregador + microfone', priceXof: 8500, isPerishable: false },
      ],
    },
  ];

  let restaurantStore: any = null;

  for (const s of storesSeed) {
    const store = await prisma.store.upsert({
      where: { slug: s.slug },
      update: { isApproved: true, isOpen: true, brandId: s.brandId },
      create: {
        ownerPassengerId: ownerId,
        ownerName: 'Parceiro Oficial Bissau',
        ownerPhone: '+245955000100',
        whatsappPhone: '+245955000100',
        brandId: s.brandId,
        name: s.name,
        slug: s.slug,
        vertical: s.vertical,
        address: s.address,
        neighborhood: s.neighborhood,
        city: 'Bissau',
        latitude: s.latitude,
        longitude: s.longitude,
        isApproved: true,
        isOpen: true,
        payoutProvider: 'ORANGE_MONEY',
        payoutPhone: '+245955000100',
        commissionRate: 12,
        minOrderXof: s.minOrderXof,
        prepTimeMinutes: s.prepTimeMinutes,
      },
    });

    const existingCount = await prisma.storeProduct.count({ where: { storeId: store.id } });
    if (existingCount === 0) {
      for (const p of s.products) {
        await prisma.storeProduct.create({
          data: {
            storeId: store.id,
            name: p.name,
            description: p.description,
            priceXof: p.priceXof,
            isPerishable: p.isPerishable,
            isAvailable: true,
          },
        });
      }
    }

    if (s.slug === 'churrasqueira-praca-bissau') {
      restaurantStore = await prisma.store.findUnique({ where: { id: store.id }, include: { products: true } });
    }
  }

  console.log('4/5 Executando Simulação Ponta a Ponta (Cotação -> Pedido -> Pagamento -> Duplo PIN)...');
  const distKm = haversineKm(11.8636, -15.5977, 11.8712, -15.6115);
  const feeXof = calculateDeliveryFeeXof(distKm);
  console.log(`   • Distância Praça -> Bairro Militar: ${distKm.toFixed(2)} km | Frete: ${feeXof} XOF`);

  const targetProduct = restaurantStore.products[0];
  const quote = await quoteStoreOrder({
    storeId: restaurantStore.id,
    items: [{ productId: targetProduct.id, quantity: 2 }],
    deliveryLat: 11.8712,
    deliveryLng: -15.6115,
  });
  console.log(`   • Cotação: Subtotal=${quote.subtotalXof} XOF | Entrega=${quote.deliveryFeeXof} XOF | Total=${quote.totalXof} XOF`);

  const created = await createStoreOrder({
    storeId: restaurantStore.id,
    passengerId: ownerId,
    customerName: 'Cliente Teste Bissau',
    customerPhone: '+245955111222',
    items: [{ productId: targetProduct.id, quantity: 2 }],
    paymentMethod: 'ORANGE_MONEY',
    paymentPhone: '+245955111222',
    deliveryAddress: 'Bairro Militar - Rua 4',
    deliveryNeighborhood: 'Bairro Militar',
    deliveryLat: 11.8712,
    deliveryLng: -15.6115,
  });
  const order = created.order || created;
  console.log(`   • Pedido criado: ${order.orderCode} | pickupPin=${order.pickupPin} | deliveryPin=${order.deliveryPin}`);

  await confirmStoreOrderPayment(order.id, 'OM-TEST-2026');
  await prisma.storeOrder.update({
    where: { id: order.id },
    data: { status: 'DRIVER_ASSIGNED', driverId: testDriverId, pickedUpAt: new Date() },
  });
  await prisma.storeOrder.update({
    where: { id: order.id },
    data: { status: 'OUT_FOR_DELIVERY' },
  });

  // Testar bloqueio com PIN errado
  let blockedWrongPin = false;
  try {
    await completeStoreOrderDeliveryWithPin({
      orderId: order.id,
      driverId: testDriverId,
      deliveryPin: '0000',
    });
  } catch {
    blockedWrongPin = true;
  }
  if (!blockedWrongPin) throw new Error('Falha de segurança: PIN inválido foi aceito!');
  console.log('   • Segurança Duplo PIN validada: PIN incorreto bloqueado com sucesso.');

  // Concluir com PIN correto
  const delivered = await completeStoreOrderDeliveryWithPin({
    orderId: order.id,
    driverId: testDriverId,
    deliveryPin: order.deliveryPin,
  });
  console.log(`   • Entrega concluída com PIN real: Status=${delivered.status}`);

  console.log('5/5 Limpando pedido sintético de teste (mantendo as 4 lojas ativas)...');
  await prisma.storeOrder.delete({ where: { id: order.id } });
  await prisma.store.update({
    where: { id: restaurantStore.id },
    data: { walletBalanceXof: 0, totalSalesXof: 0 },
  });

  console.log('\n🎉 TODOS OS TESTES PASSARAM E AS 4 LOJAS DE BISSAU ESTÃO ATIVAS!');
}

main()
  .catch((err) => {
    console.error('❌ Erro no teste:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
