// Tabela Oficial Ponto-a-Ponto DGVTT (Direção Geral de Viação e Transportes Terrestres — Guiné-Bissau)
// Aplicada a Táxi e Toca-Toca em Bissau (ida e volta)

export interface BissauZone {
  id: string;
  label: string;
  lat: number;
  lng: number;
  aliases: string[];
}

export const BISSAU_ZONES: BissauZone[] = [
  { id: 'CIDADE', label: 'Centro / Cidade', lat: 11.8636, lng: -15.5977, aliases: ['cidade', 'centro', 'praca', 'praça', 'imperio', 'palacio', 'palácio'] },
  { id: 'BANDIM', label: 'Mercado de Bandim', lat: 11.8601, lng: -15.6152, aliases: ['bandim', 'mercado bandim', 'merc. bandim', 'bandim ii'] },
  { id: 'CHAPA', label: 'Chapa de Bissau', lat: 11.8568, lng: -15.6025, aliases: ['chapa', 'chapa de bissau'] },
  { id: 'CRISTO_REDENTOR', label: 'Cristo Redentor', lat: 11.8655, lng: -15.6055, aliases: ['cristo redentor'] },
  { id: 'BELEM_MISSIRA', label: 'Belém / Missira', lat: 11.8668, lng: -15.6122, aliases: ['belem', 'belém', 'missira', 'cabaceira'] },
  { id: 'BAIRRO_AJUDA', label: "Bairro d'Ajuda", lat: 11.8685, lng: -15.6260, aliases: ['ajuda', "d'ajuda", 'bairro ajuda', '1a fase', '2a fase'] },
  { id: 'HOSP_3_AGOSTO', label: 'Hospital 3 de Agosto', lat: 11.8672, lng: -15.6168, aliases: ['3 de agosto', 'hospital 3'] },
  { id: 'INTERNACIONAL', label: 'Bairro Internacional', lat: 11.8698, lng: -15.6210, aliases: ['internacional'] },
  { id: 'EMB_AMERICA', label: 'Hotel / Emb. América', lat: 11.8705, lng: -15.6185, aliases: ['embaixada', 'america', 'américa', 'hoti'] },
  { id: 'BAIRRO_MILITAR', label: 'Bairro Militar', lat: 11.8712, lng: -15.6115, aliases: ['b. militar', 'bairro militar', 'predio nino', 'somec', 'feira militar', 't. mamudo'] },
  { id: 'BRA_SEMINARIO', label: 'Brá / Seminário', lat: 11.8765, lng: -15.6195, aliases: ['bra', 'brá', 'seminario', 'seminário'] },
  { id: 'PARAGEM_CENTRAL', label: 'Paragem Central', lat: 11.8752, lng: -15.6145, aliases: ['paragem central', 'pag centarl'] },
  { id: 'GUIMETAL', label: 'Guimetal', lat: 11.8795, lng: -15.6175, aliases: ['guimetal'] },
  { id: 'SAO_PAULO', label: 'São Paulo', lat: 11.8742, lng: -15.6042, aliases: ['sao paulo', 'são paulo'] },
  { id: 'HAFIA', label: 'Háfia', lat: 11.8835, lng: -15.6225, aliases: ['hafia', 'háfia'] },
  { id: 'PARAGEM_MANJACO', label: 'Paragem Manjaco', lat: 11.8860, lng: -15.6285, aliases: ['manjaco'] },
  { id: 'AEROPORTO', label: 'Aeroporto Osvaldo Vieira', lat: 11.8948, lng: -15.6537, aliases: ['aeroporto', 'acroporto', 'rotunda de aeroporto'] },
  { id: 'BASE_AEREA', label: 'Base Aérea / Praklas', lat: 11.8995, lng: -15.6610, aliases: ['base aerea', 'base aérea', 'praklas', 'plack ii'] },
  { id: 'BISSALANCA', label: 'Bissalancã', lat: 11.9085, lng: -15.6720, aliases: ['bissalanca', 'bissalancã', 'poilao', 'poilão'] },
  { id: 'ENTERRAMENTO', label: 'Enterramento', lat: 11.8810, lng: -15.6310, aliases: ['enterramento', 'eenterramento'] },
  { id: 'STENACKS', label: 'Stenacks', lat: 11.8775, lng: -15.6265, aliases: ['stenacks'] },
  { id: 'ENA', label: 'ENA / CENFA', lat: 11.8855, lng: -15.6390, aliases: ['ena', 'cenfa'] },
  { id: 'CUPUL', label: 'Bairro Cupul', lat: 11.8890, lng: -15.6440, aliases: ['cupul'] },
  { id: 'AV_BRASIL', label: 'Av. Brasil', lat: 11.8615, lng: -15.6030, aliases: ['av. brasil', 'av. brazil', 'brazil'] },
  { id: 'PAULO_BARROS', label: 'Paulo Barros', lat: 11.8592, lng: -15.6068, aliases: ['paulo barros'] },
  { id: 'CARACOL', label: 'Caracol', lat: 11.8575, lng: -15.6115, aliases: ['caracol'] },
  { id: 'ZONA_7', label: 'Zona 7', lat: 11.8622, lng: -15.6235, aliases: ['zona 7'] },
  { id: 'BAIRRO_PLANO', label: 'Bairro Plano', lat: 11.8640, lng: -15.6285, aliases: ['plano', 'bairro plano'] },
  { id: 'BAIRRO_MINISTROS', label: 'Bairro Ministros', lat: 11.8652, lng: -15.6330, aliases: ['ministros', 'ministro'] },
  { id: 'CUNTUM_MADINA', label: 'Cuntum Madina', lat: 11.8675, lng: -15.6395, aliases: ['cuntum', 'madina', 'lufundam'] },
  { id: 'QUELELE', label: 'Quelelé', lat: 11.8555, lng: -15.6290, aliases: ['quelele', 'quelelé', 'qullele', 'shel'] },
  { id: 'GUINE_VISAO', label: 'Guiné Visão', lat: 11.8588, lng: -15.6245, aliases: ['guine visao', 'guiné visão', 'g.visao', 'g.visão'] },
  { id: 'SOBRADE', label: 'Sobrade', lat: 11.8565, lng: -15.6345, aliases: ['sobrade'] },
  { id: 'PONTA_NETO', label: 'Ponta Neto', lat: 11.8535, lng: -15.6395, aliases: ['ponta neto'] },
  { id: 'BOR', label: 'Bôr / Terminal TUB', lat: 11.8510, lng: -15.6470, aliases: ['bor', 'bôr'] },
  { id: 'ALDEIA_SOS', label: 'Aldeia SOS', lat: 11.8525, lng: -15.6155, aliases: ['aldeia sos'] },
  { id: 'CEMITERIO_NHALA', label: "Cemitério N'Hala", lat: 11.8505, lng: -15.6215, aliases: ['nhala', "n'hala"] },
  { id: 'BISSACK', label: 'Bairro Bissack / Pessak', lat: 11.8475, lng: -15.6290, aliases: ['bissack', 'pessak', 'ponte cibe', 'ponte de cibe'] },
  { id: 'TCHADA', label: 'Cruzamento Coqueiro / Tchada', lat: 11.8585, lng: -15.5960, aliases: ['coqueiro', 'tchada'] },
  { id: 'SANTA_LUZIA', label: 'Santa Luzia', lat: 11.8554, lng: -15.6058, aliases: ['santa luzia', 'st luzia', '2a esquadra'] },
  { id: 'DJAAL', label: 'Entrada de Djaal', lat: 11.9150, lng: -15.6780, aliases: ['djaal'] },
  { id: 'SAO_VICENTE', label: 'São Vicente Paulo', lat: 11.8665, lng: -15.5935, aliases: ['sao vicente', 'são vicente'] },
  { id: 'QG', label: 'Estado Maior / QG', lat: 11.8695, lng: -15.5910, aliases: ['estado maior', 'qg', 'q.g', 'feira de qg', 'feira qg'] },
  { id: 'BAIRRO_LUANDA', label: 'Bairro Luanda', lat: 11.8745, lng: -15.5885, aliases: ['luanda'] },
  { id: 'MPANTCHA', label: "Bairro M'Pantcha", lat: 11.8785, lng: -15.5855, aliases: ['mpantcha', "m'pantcha", 'empantcha'] },
  { id: 'ANTULA', label: 'Antula', lat: 11.8895, lng: -15.5810, aliases: ['antula', 'banculem', 'ondame', 'ndame', 'piana'] },
  { id: 'ANT_COMBATENTES', label: 'Antigos Combatentes', lat: 11.8835, lng: -15.5845, aliases: ['combatentes', 'combatente'] },
  { id: 'PLUBA', label: 'Plubá', lat: 11.8780, lng: -15.5930, aliases: ['pluba', 'plubá', 'puba', 'abilio santos'] },
  { id: 'CUPILUM', label: 'Cupilum', lat: 11.8648, lng: -15.6010, aliases: ['cupilum', 'cupilun', 'bombeiros'] },
  { id: 'PEFINE', label: 'Pefine', lat: 11.8715, lng: -15.5820, aliases: ['pefine', 'veterinaria'] },
  { id: 'ESTADIO_24_SET', label: 'Estádio 24 de Setembro', lat: 11.8625, lng: -15.6195, aliases: ['estadio', '24 de setembro'] },
  { id: 'LALA_QUEMA', label: 'Lala Quema', lat: 11.8645, lng: -15.6365, aliases: ['lala quema', 'lala queima'] },
  { id: 'DJOLO', label: 'Entrada Djoló', lat: 11.8940, lng: -15.5760, aliases: ['djolo', 'djoló'] },
  { id: 'PENHA', label: 'Bambu / Penha', lat: 11.8820, lng: -15.6050, aliases: ['bambu', 'penha'] },
  { id: 'MATANDIM', label: 'Matandim', lat: 11.8760, lng: -15.6430, aliases: ['matandim'] },
  { id: 'BRENE', label: 'Brene', lat: 11.8920, lng: -15.6350, aliases: ['brene'] },
  { id: 'SAFIM', label: 'Safim', lat: 11.9510, lng: -15.6490, aliases: ['safim', 'salim'] },
  { id: 'BLOLA', label: 'Blolá', lat: 11.8730, lng: -15.5975, aliases: ['blola', 'blolá'] },
  { id: 'GERICO', label: 'Gericó', lat: 11.8840, lng: -15.5950, aliases: ['gerico', 'gericó'] },
  { id: 'PILUM', label: 'Pilum', lat: 11.8760, lng: -15.5990, aliases: ['pilum'] },
];

// Tabela Oficial DGVTT (Rotas bidirecionais: [ZonaA, ZonaB, PreçoXOF])
const DGVTT_ROUTES_RAW: Array<[string, string, number]> = [
  ['CIDADE', 'BANDIM', 225],
  ['CIDADE', 'CHAPA', 250],
  ['CIDADE', 'CRISTO_REDENTOR', 275],
  ['CIDADE', 'BELEM_MISSIRA', 300],
  ['CIDADE', 'BAIRRO_AJUDA', 350],
  ['CIDADE', 'HOSP_3_AGOSTO', 375],
  ['CIDADE', 'INTERNACIONAL', 425],
  ['CIDADE', 'EMB_AMERICA', 450],
  ['CIDADE', 'BAIRRO_MILITAR', 475],
  ['CIDADE', 'BRA_SEMINARIO', 475],
  ['CIDADE', 'PARAGEM_CENTRAL', 525],
  ['CIDADE', 'GUIMETAL', 550],
  ['CIDADE', 'SAO_PAULO', 575],
  ['CIDADE', 'HAFIA', 650],
  ['CIDADE', 'PARAGEM_MANJACO', 675],
  ['CIDADE', 'AEROPORTO', 750],
  ['CIDADE', 'BASE_AEREA', 800],
  ['CIDADE', 'BISSALANCA', 950],
  ['CIDADE', 'ENTERRAMENTO', 650],
  ['CIDADE', 'STENACKS', 575],
  ['CIDADE', 'ENA', 700],
  ['CIDADE', 'CUPUL', 775],
  ['CIDADE', 'AV_BRASIL', 175],
  ['CIDADE', 'PAULO_BARROS', 250],
  ['CIDADE', 'CARACOL', 275],
  ['CIDADE', 'ZONA_7', 375],
  ['CIDADE', 'BAIRRO_PLANO', 375],
  ['CIDADE', 'BAIRRO_MINISTROS', 425],
  ['CIDADE', 'CUNTUM_MADINA', 450],
  ['CIDADE', 'QUELELE', 550],
  ['CIDADE', 'GUINE_VISAO', 500],
  ['CIDADE', 'SOBRADE', 525],
  ['CIDADE', 'PONTA_NETO', 575],
  ['CIDADE', 'BOR', 600],
  ['CIDADE', 'ALDEIA_SOS', 275],
  ['CIDADE', 'CEMITERIO_NHALA', 325],
  ['CIDADE', 'BISSACK', 375],
  ['CIDADE', 'TCHADA', 200],
  ['CIDADE', 'SANTA_LUZIA', 250],
  ['CIDADE', 'DJAAL', 700],
  ['CIDADE', 'SAO_VICENTE', 275],
  ['CIDADE', 'QG', 275],
  ['CIDADE', 'BAIRRO_LUANDA', 350],
  ['CIDADE', 'MPANTCHA', 375],
  ['CIDADE', 'ANTULA', 425],
  ['CIDADE', 'ANT_COMBATENTES', 450],
  ['CIDADE', 'PLUBA', 350],
  ['CIDADE', 'CUPILUM', 225],
  ['CIDADE', 'PEFINE', 325],
  ['CIDADE', 'ESTADIO_24_SET', 375],
  ['CIDADE', 'SAFIM', 950],
  ['CIDADE', 'MATANDIM', 450],
  ['CIDADE', 'DJOLO', 375],
  ['CIDADE', 'GERICO', 350],

  // Mercado de Bandim
  ['BANDIM', 'CHAPA', 175],
  ['BANDIM', 'BELEM_MISSIRA', 225],
  ['BANDIM', 'BAIRRO_AJUDA', 275],
  ['BANDIM', 'HOSP_3_AGOSTO', 275],
  ['BANDIM', 'INTERNACIONAL', 325],
  ['BANDIM', 'EMB_AMERICA', 350],
  ['BANDIM', 'BAIRRO_MILITAR', 375],
  ['BANDIM', 'PARAGEM_CENTRAL', 375],
  ['BANDIM', 'ENTERRAMENTO', 450],
  ['BANDIM', 'BRA_SEMINARIO', 400],
  ['BANDIM', 'LALA_QUEMA', 350],
  ['BANDIM', 'HAFIA', 300],
  ['BANDIM', 'PARAGEM_MANJACO', 525],
  ['BANDIM', 'AEROPORTO', 550],
  ['BANDIM', 'BASE_AEREA', 575],
  ['BANDIM', 'STENACKS', 450],
  ['BANDIM', 'CARACOL', 200],
  ['BANDIM', 'AV_BRASIL', 200],
  ['BANDIM', 'ZONA_7', 225],
  ['BANDIM', 'BAIRRO_MINISTROS', 250],
  ['BANDIM', 'CUNTUM_MADINA', 375],
  ['BANDIM', 'BAIRRO_PLANO', 325],
  ['BANDIM', 'GUINE_VISAO', 250],
  ['BANDIM', 'SOBRADE', 325],
  ['BANDIM', 'PONTA_NETO', 375],
  ['BANDIM', 'BOR', 425],
  ['BANDIM', 'CEMITERIO_NHALA', 200],
  ['BANDIM', 'BISSACK', 225],
  ['BANDIM', 'CUPILUM', 200],
  ['BANDIM', 'TCHADA', 200],
  ['BANDIM', 'SANTA_LUZIA', 225],
  ['BANDIM', 'SAO_VICENTE', 225],
  ['BANDIM', 'QG', 250],
  ['BANDIM', 'BAIRRO_LUANDA', 325],
  ['BANDIM', 'MPANTCHA', 375],
  ['BANDIM', 'ANTULA', 425],
  ['BANDIM', 'ANT_COMBATENTES', 450],
  ['BANDIM', 'BLOLA', 250],
  ['BANDIM', 'SAO_PAULO', 450],
  ['BANDIM', 'MATANDIM', 250],
  ['BANDIM', 'DJOLO', 350],
  ['BANDIM', 'SAFIM', 550],

  // Santa Luzia
  ['SANTA_LUZIA', 'CHAPA', 250],
  ['SANTA_LUZIA', 'CRISTO_REDENTOR', 275],
  ['SANTA_LUZIA', 'BELEM_MISSIRA', 325],
  ['SANTA_LUZIA', 'BAIRRO_AJUDA', 350],
  ['SANTA_LUZIA', 'EMB_AMERICA', 425],
  ['SANTA_LUZIA', 'BAIRRO_MILITAR', 450],
  ['SANTA_LUZIA', 'PARAGEM_CENTRAL', 525],
  ['SANTA_LUZIA', 'BRA_SEMINARIO', 525],
  ['SANTA_LUZIA', 'GUIMETAL', 550],
  ['SANTA_LUZIA', 'HAFIA', 575],
  ['SANTA_LUZIA', 'AEROPORTO', 650],
  ['SANTA_LUZIA', 'AV_BRASIL', 275],
  ['SANTA_LUZIA', 'PAULO_BARROS', 275],
  ['SANTA_LUZIA', 'CARACOL', 325],
  ['SANTA_LUZIA', 'ZONA_7', 375],
  ['SANTA_LUZIA', 'BAIRRO_PLANO', 425],
  ['SANTA_LUZIA', 'BAIRRO_MINISTROS', 450],
  ['SANTA_LUZIA', 'SOBRADE', 375],
  ['SANTA_LUZIA', 'QUELELE', 450],
  ['SANTA_LUZIA', 'QG', 200],

  // Caracol
  ['CARACOL', 'BELEM_MISSIRA', 200],
  ['CARACOL', 'BAIRRO_AJUDA', 225],
  ['CARACOL', 'INTERNACIONAL', 250],
  ['CARACOL', 'EMB_AMERICA', 375],
  ['CARACOL', 'BAIRRO_MILITAR', 375],
  ['CARACOL', 'PARAGEM_CENTRAL', 375],
  ['CARACOL', 'HAFIA', 450],
  ['CARACOL', 'AEROPORTO', 525],
  ['CARACOL', 'ZONA_7', 200],
  ['CARACOL', 'BAIRRO_PLANO', 225],
  ['CARACOL', 'BAIRRO_MINISTROS', 250],
  ['CARACOL', 'CUNTUM_MADINA', 375],
  ['CARACOL', 'GUINE_VISAO', 200],
  ['CARACOL', 'SOBRADE', 225],
  ['CARACOL', 'QUELELE', 250],
  ['CARACOL', 'PEFINE', 325],
  ['CARACOL', 'ESTADIO_24_SET', 250],
  ['CARACOL', 'CHAPA', 225],
  ['CARACOL', 'BOR', 325],

  // Quelelé
  ['QUELELE', 'GUINE_VISAO', 200],
  ['QUELELE', 'BAIRRO_AJUDA', 250],
  ['QUELELE', 'BELEM_MISSIRA', 275],
  ['QUELELE', 'QG', 550],
  ['QUELELE', 'BAIRRO_MILITAR', 250],
  ['QUELELE', 'PARAGEM_CENTRAL', 250],
  ['QUELELE', 'HAFIA', 325],
  ['QUELELE', 'AV_BRASIL', 375],
  ['QUELELE', 'PEFINE', 525],
  ['QUELELE', 'PLUBA', 450],
  ['QUELELE', 'SAO_PAULO', 450],

  // Paragem Central
  ['PARAGEM_CENTRAL', 'BAIRRO_MILITAR', 250],
  ['PARAGEM_CENTRAL', 'BAIRRO_AJUDA', 250],
  ['PARAGEM_CENTRAL', 'BELEM_MISSIRA', 275],
  ['PARAGEM_CENTRAL', 'CHAPA', 325],
  ['PARAGEM_CENTRAL', 'PEFINE', 450],
  ['PARAGEM_CENTRAL', 'QG', 525],
  ['PARAGEM_CENTRAL', 'AV_BRASIL', 450],
  ['PARAGEM_CENTRAL', 'AEROPORTO', 275],
  ['PARAGEM_CENTRAL', 'SAO_PAULO', 450],
  ['PARAGEM_CENTRAL', 'PLUBA', 450],

  // Bairro Militar
  ['BAIRRO_MILITAR', 'HOSP_3_AGOSTO', 225],
  ['BAIRRO_MILITAR', 'QG', 450],
  ['BAIRRO_MILITAR', 'SAO_PAULO', 225],
  ['BAIRRO_MILITAR', 'BAIRRO_AJUDA', 275],
  ['BAIRRO_MILITAR', 'HAFIA', 350],
  ['BAIRRO_MILITAR', 'BLOLA', 450],
  ['BAIRRO_MILITAR', 'BOR', 450],
  ['BAIRRO_MILITAR', 'MATANDIM', 550],
  ['BAIRRO_MILITAR', 'AEROPORTO', 425],
  ['BAIRRO_MILITAR', 'SAFIM', 675],
  ['BAIRRO_MILITAR', 'ENA', 400],
  ['BAIRRO_MILITAR', 'CUNTUM_MADINA', 450],
  ['BAIRRO_MILITAR', 'PLUBA', 400],
  ['BAIRRO_MILITAR', 'GUIMETAL', 250],
  ['BAIRRO_MILITAR', 'SOBRADE', 275],

  // Aeroporto & ENA & São Paulo & Outros
  ['AEROPORTO', 'GUIMETAL', 250],
  ['AEROPORTO', 'BISSALANCA', 325],
  ['AEROPORTO', 'BRENE', 275],
  ['AEROPORTO', 'BASE_AEREA', 225],
  ['AEROPORTO', 'ENA', 275],
  ['AEROPORTO', 'DJOLO', 375],
  ['AEROPORTO', 'SAFIM', 525],
  ['AEROPORTO', 'SAO_PAULO', 350],
  ['AEROPORTO', 'HAFIA', 225],
  ['AEROPORTO', 'BRA_SEMINARIO', 275],
  ['AEROPORTO', 'QG', 650],

  ['ANT_COMBATENTES', 'ANTULA', 325],
  ['ANT_COMBATENTES', 'GUIMETAL', 350],
  ['ANT_COMBATENTES', 'DJOLO', 325],
  ['ANT_COMBATENTES', 'BRENE', 475],
  ['ANT_COMBATENTES', 'BAIRRO_MILITAR', 350],
  ['ANT_COMBATENTES', 'QUELELE', 400],
  ['ANT_COMBATENTES', 'PONTA_NETO', 425],
  ['ANT_COMBATENTES', 'BOR', 450],
  ['ANT_COMBATENTES', 'MATANDIM', 475],
  ['ANT_COMBATENTES', 'SAO_PAULO', 325],
  ['ANT_COMBATENTES', 'HAFIA', 375],
  ['ANT_COMBATENTES', 'AEROPORTO', 400],
  ['ANT_COMBATENTES', 'ENA', 375],
  ['ANT_COMBATENTES', 'ESTADIO_24_SET', 325],
  ['ANT_COMBATENTES', 'CUNTUM_MADINA', 500],
  ['ANT_COMBATENTES', 'BISSALANCA', 525],

  ['PENHA', 'BISSALANCA', 425],
  ['PENHA', 'BOR', 275],
  ['PENHA', 'QUELELE', 225],
  ['PENHA', 'MATANDIM', 325],
  ['PENHA', 'GUIMETAL', 225],
  ['PENHA', 'HAFIA', 275],
  ['PENHA', 'AEROPORTO', 300],
  ['PENHA', 'PONTA_NETO', 250],
  ['PENHA', 'BRENE', 425],
  ['PENHA', 'ENA', 275],
  ['PENHA', 'DJOLO', 325],
  ['PENHA', 'CUPUL', 325],
  ['PENHA', 'SAFIM', 600],

  ['GUIMETAL', 'HAFIA', 225],
  ['GUIMETAL', 'BISSALANCA', 375],
  ['GUIMETAL', 'QUELELE', 275],
  ['GUIMETAL', 'PONTA_NETO', 300],
  ['GUIMETAL', 'BOR', 325],
  ['GUIMETAL', 'ENA', 225],
  ['GUIMETAL', 'CUPUL', 275],
  ['GUIMETAL', 'MATANDIM', 375],

  ['SAO_PAULO', 'ANTULA', 250],
  ['SAO_PAULO', 'PENHA', 250],
  ['SAO_PAULO', 'ZONA_7', 450],
  ['SAO_PAULO', 'BELEM_MISSIRA', 400],
  ['SAO_PAULO', 'BAIRRO_AJUDA', 350],
  ['SAO_PAULO', 'BOR', 500],
  ['SAO_PAULO', 'PILUM', 450],
  ['SAO_PAULO', 'PLUBA', 350],
  ['SAO_PAULO', 'ENA', 250],
  ['SAO_PAULO', 'ENTERRAMENTO', 350],

  ['ENA', 'ANTULA', 425],
  ['ENA', 'PLUBA', 500],
  ['ENA', 'BELEM_MISSIRA', 350],
  ['ENA', 'QG', 550],
  ['ENA', 'PEFINE', 375],
  ['ENA', 'CUPILUM', 400],
  ['ENA', 'CUNTUM_MADINA', 325],
  ['ENA', 'HAFIA', 250],
  ['ENA', 'BOR', 300],
  ['ENA', 'MATANDIM', 350],

  ['PLUBA', 'ENTERRAMENTO', 550],
  ['PLUBA', 'ESTADIO_24_SET', 450],
  ['PLUBA', 'ZONA_7', 450],
  ['PLUBA', 'BAIRRO_LUANDA', 250],
  ['PLUBA', 'ANTULA', 200],
  ['PLUBA', 'CUNTUM_MADINA', 475],
  ['PLUBA', 'HAFIA', 650],

  ['SAFIM', 'ANTULA', 775],
  ['SAFIM', 'PLUBA', 850],
  ['SAFIM', 'BELEM_MISSIRA', 700],
  ['SAFIM', 'ENTERRAMENTO', 700],
  ['SAFIM', 'HAFIA', 500],
  ['SAFIM', 'QG', 950],
];

const ROUTE_LOOKUP = new Map<string, number>();
for (const [a, b, price] of DGVTT_ROUTES_RAW) {
  ROUTE_LOOKUP.set(`${a}::${b}`, price);
  ROUTE_LOOKUP.set(`${b}::${a}`, price);
}

function normalizeStr(s?: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function detectBissauZone(address?: string, lat?: number, lng?: number): BissauZone | null {
  const norm = normalizeStr(address);
  if (norm.length >= 3) {
    for (const z of BISSAU_ZONES) {
      if (z.aliases.some((alias) => norm.includes(normalizeStr(alias)))) {
        return z;
      }
    }
  }
  if (typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng)) {
    let best: BissauZone | null = null;
    let bestDist = 1.45; // raio máximo de 1.45 km para associar ao bairro oficial
    for (const z of BISSAU_ZONES) {
      const d = haversineKm(lat, lng, z.lat, z.lng);
      if (d < bestDist) {
        bestDist = d;
        best = z;
      }
    }
    return best;
  }
  return null;
}

export function findDgvttOfficialFare(params: {
  originAddress?: string;
  destinationAddress?: string;
  originLat?: number;
  originLng?: number;
  destinationLat?: number;
  destinationLng?: number;
  extraZones?: Array<{ name: string; lat: number; lng: number }>;
}): { priceXof: number; routeLabel: string } | null {
  let originZone = detectBissauZone(params.originAddress, params.originLat, params.originLng);
  let destZone = detectBissauZone(params.destinationAddress, params.destinationLat, params.destinationLng);

  // Cruzamento dinâmico com novos bairros/pontos cadastrados no banco de dados (Admin)
  if ((!originZone || !destZone) && Array.isArray(params.extraZones) && params.extraZones.length > 0) {
    if (!originZone && typeof params.originLat === 'number' && typeof params.originLng === 'number') {
      const nearOrigin = params.extraZones.find((ez) => haversineKm(params.originLat!, params.originLng!, ez.lat, ez.lng) <= 1.2);
      if (nearOrigin) originZone = detectBissauZone(nearOrigin.name, nearOrigin.lat, nearOrigin.lng);
    }
    if (!destZone && typeof params.destinationLat === 'number' && typeof params.destinationLng === 'number') {
      const nearDest = params.extraZones.find((ez) => haversineKm(params.destinationLat!, params.destinationLng!, ez.lat, ez.lng) <= 1.2);
      if (nearDest) destZone = detectBissauZone(nearDest.name, nearDest.lat, nearDest.lng);
    }
  }

  if (!originZone || !destZone) return null;
  if (originZone.id === destZone.id) {
    return { priceXof: 200, routeLabel: `DGVTT Local: ${originZone.label}` };
  }

  const price = ROUTE_LOOKUP.get(`${originZone.id}::${destZone.id}`);
  if (!price) return null;

  return {
    priceXof: price,
    routeLabel: `Tabela Oficial DGVTT (${originZone.label} ↔ ${destZone.label})`,
  };
}
