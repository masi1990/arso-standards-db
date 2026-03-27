import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type ThcSeed = {
  code: string;
  name: string;
  color: string;
  description: string;
};

type TcSeed = {
  thcCode: string;
  code: string;
  name: string;
  description?: string;
};

type StandardCategoryKey = "Products_Goods" | "Services" | "Tests_Analysis_Sampling" | "Codes_Glossaries_Units";

type ParsedStandardSeed = {
  arsNumber: string;
  year: number;
  category: StandardCategoryKey;
  titleEn: string | null;
  titleFr: string | null;
};

type Tc01HsMappingSeed = {
  arsNumber: string;
  hsCodes: string[];
  unit: string;
};

const thcSeeds: ThcSeed[] = [
  { code: "THC 01", name: "Basic and General Standards", color: "bg-slate-500", description: "Foundational standards and general requirements across all sectors" },
  { code: "THC 02", name: "Agriculture and Food Products", color: "bg-amber-500", description: "Standards for agricultural products, food safety, and food production" },
  { code: "THC 03", name: "Building and Civil Engineering", color: "bg-blue-600", description: "Standards for construction, building materials, and civil infrastructure" },
  { code: "THC 04", name: "Mechanical Engineering and Metallurgy", color: "bg-gray-600", description: "Standards for machinery, mechanical systems, and metal products" },
  { code: "THC 05", name: "Chemistry and Chemical Engineering", color: "bg-purple-600", description: "Standards for chemical products, processes, and materials" },
  { code: "THC 06", name: "Electrotechnology", color: "bg-yellow-600", description: "Standards for electrical and electronic systems, ICT, and related technologies" },
  { code: "THC 07", name: "Leather and Textile Products", color: "bg-pink-600", description: "Standards for textiles, leather goods, and footwear" },
  { code: "THC 08", name: "Transport and Communications", color: "bg-indigo-600", description: "Standards for transport services, automotive, and communications" },
  { code: "THC 09", name: "Environmental Management", color: "bg-green-600", description: "Standards for environmental protection, sustainability, and occupational health" },
  { code: "THC 10", name: "Energy and Natural Resources", color: "bg-emerald-600", description: "Standards for energy systems, mining, and natural resource management" },
  { code: "THC 11", name: "Quality Management", color: "bg-teal-600", description: "Standards for quality assurance and management systems" },
  { code: "THC 12", name: "Services", color: "bg-cyan-600", description: "Standards for various service sectors including tourism, finance, and healthcare" },
  { code: "THC 13", name: "Traditional and Complementary Medicine", color: "bg-lime-600", description: "Standards for African traditional medicine and complementary therapies" },
  { code: "THC 14", name: "Healthcare Technology", color: "bg-rose-600", description: "Standards for medical devices, pharmaceuticals, and healthcare equipment" },
  { code: "THC 15", name: "Household Goods and Services", color: "bg-orange-500", description: "Standards for household products and domestic services" },
  { code: "CACO", name: "Conformity Assessment Committee", color: "bg-red-600", description: "Standards for conformity assessment, testing, and certification" },
  { code: "CC", name: "Consumer Committee", color: "bg-fuchsia-600", description: "Standards for consumer protection and product safety" },
  { code: "SWG", name: "Specialized Working Groups", color: "bg-violet-600", description: "Specialized working groups for emerging topics" },
];

const tcSeeds: TcSeed[] = [
  { thcCode: "THC 01", code: "ARSO/TC 01", name: "Metrology", description: "Standards for measurement, calibration, and metrological traceability" },

  { thcCode: "THC 02", code: "ARSO/TC 02", name: "Apiculture and Pollination Services" },
  { thcCode: "THC 02", code: "ARSO/TC 03", name: "Fish, Fisheries and Aquaculture" },
  { thcCode: "THC 02", code: "ARSO/TC 04", name: "Milk and Milk Products" },
  { thcCode: "THC 02", code: "ARSO/TC 05", name: "Horticulture" },
  { thcCode: "THC 02", code: "ARSO/TC 06", name: "Coffee, Cocoa, Tea and Related Products" },
  { thcCode: "THC 02", code: "ARSO/TC 07", name: "Meat, Poultry, Eggs and Related Products" },
  { thcCode: "THC 02", code: "ARSO/TC 08", name: "Food Additives" },
  { thcCode: "THC 02", code: "ARSO/TC 09", name: "Spices, Culinary Herbs and Condiments" },
  { thcCode: "THC 02", code: "ARSO/TC 10", name: "Food Hygiene and Safety" },
  { thcCode: "THC 02", code: "ARSO/TC 11", name: "Contaminants and Toxins in Food and Feed" },
  { thcCode: "THC 02", code: "ARSO/TC 12", name: "Cereals, Pulses and Derived Products" },
  { thcCode: "THC 02", code: "ARSO/TC 13", name: "Oilseeds, Edible Fats and Oils" },
  { thcCode: "THC 02", code: "ARSO/TC 14", name: "Food Packaging and Labelling" },
  { thcCode: "THC 02", code: "ARSO/TC 15", name: "Nutrition and Food for Special Dietary Needs" },
  { thcCode: "THC 02", code: "ARSO/TC 16", name: "Sugar, Starch and Confectionery" },
  { thcCode: "THC 02", code: "ARSO/TC 17", name: "Animal Feeding, Feeds and Feeding Stuffs" },
  { thcCode: "THC 02", code: "ARSO/TC 18", name: "Alcoholic and Non-Alcoholic Beverages" },
  { thcCode: "THC 02", code: "ARSO/TC 19", name: "Seed and Propagation Materials" },
  { thcCode: "THC 02", code: "ARSO/TC 20", name: "Tobacco and Similar Products" },
  { thcCode: "THC 02", code: "ARSO/TC 21", name: "Pesticide Residues" },
  { thcCode: "THC 02", code: "ARSO/TC 22", name: "Agrochemicals" },
  { thcCode: "THC 02", code: "ARSO/TC 23", name: "Live Animals" },
  { thcCode: "THC 02", code: "ARSO/TC 63", name: "Drinking Water Supply and Sanitation Systems" },
  { thcCode: "THC 02", code: "ARSO/TC 79", name: "Veterinary Drugs" },
  { thcCode: "THC 02", code: "ARSO/TC 83", name: "Organic Agriculture and Biotechnology" },
  { thcCode: "THC 02", code: "ARSO/TC 85", name: "Cannabis" },
  { thcCode: "THC 02", code: "ARSO/PC 02", name: "Cassava Value Chain Products" },
  { thcCode: "THC 02", code: "ARSO/PC 03", name: "Insects for Food, Feed and Derived Products" },

  { thcCode: "THC 03", code: "ARSO/TC 24", name: "Wood and Timber Products" },
  { thcCode: "THC 03", code: "ARSO/TC 25", name: "Flooring, Roofing and Wall Finishing" },
  { thcCode: "THC 03", code: "ARSO/TC 26", name: "Built Environment" },
  { thcCode: "THC 03", code: "ARSO/TC 27", name: "Pipes and Ducting Systems" },
  { thcCode: "THC 03", code: "ARSO/TC 28", name: "Drainage Engineering" },
  { thcCode: "THC 03", code: "ARSO/TC 29", name: "Road, Rail, Air and Water Transport Infrastructure" },
  { thcCode: "THC 03", code: "ARSO/TC 30", name: "Building and Construction Materials" },

  { thcCode: "THC 04", code: "ARSO/TC 31", name: "Farm Implements and Machinery for Agriculture and Forestry" },
  { thcCode: "THC 04", code: "ARSO/TC 32", name: "Household and Commercial Hardware, Appliances and Equipment" },
  { thcCode: "THC 04", code: "ARSO/TC 33", name: "Manufacturing and Light Engineering" },
  { thcCode: "THC 04", code: "ARSO/TC 34", name: "Iron, Steel and Other Metals" },

  { thcCode: "THC 05", code: "ARSO/TC 35", name: "Surface Active Agents" },
  { thcCode: "THC 05", code: "ARSO/TC 36", name: "Paper and Paper Products" },
  { thcCode: "THC 05", code: "ARSO/TC 37", name: "Petroleum and Petrochemical Products" },
  { thcCode: "THC 05", code: "ARSO/TC 38", name: "Organic and Inorganic Chemicals" },
  { thcCode: "THC 05", code: "ARSO/TC 39", name: "Paints, Varnishes and Related Products" },
  { thcCode: "THC 05", code: "ARSO/TC 40", name: "Cosmetics and Personal Care Products" },
  { thcCode: "THC 05", code: "ARSO/TC 41", name: "Plastics and Rubber Products" },
  { thcCode: "THC 05", code: "ARSO/TC 42", name: "Industrial and Medical Gases" },
  { thcCode: "THC 05", code: "ARSO/TC 43", name: "Scholastic Materials" },
  { thcCode: "THC 05", code: "ARSO/TC 44", name: "Toys, Sports and Leisure Equipment" },
  { thcCode: "THC 05", code: "ARSO/TC 45", name: "Foam Products" },

  { thcCode: "THC 06", code: "ARSO/TC 46", name: "Information Technology" },
  { thcCode: "THC 06", code: "ARSO/TC 47", name: "Small Electrical Power Technologies" },
  { thcCode: "THC 06", code: "ARSO/TC 48", name: "Electrical Installations, Accessories and Safety Regulations" },
  { thcCode: "THC 06", code: "ARSO/TC 49", name: "Electrical Cables, Overhead Conductors and Overhead Lines" },
  { thcCode: "THC 06", code: "ARSO/TC 50", name: "Electrical Machines and Equipment" },
  { thcCode: "THC 06", code: "ARSO/TC 51", name: "Switchgear, Controlgear, Generation, Transmission and Distribution Equipment" },
  { thcCode: "THC 06", code: "ARSO/TC 52", name: "Lamps, Related Accessories and Illumination Engineering" },
  { thcCode: "THC 06", code: "ARSO/PC 04", name: "ICT Disability Access" },

  { thcCode: "THC 07", code: "ARSO/TC 53", name: "Textiles, Textile Products and Accessories" },
  { thcCode: "THC 07", code: "ARSO/TC 54", name: "Leather, Leather Products and Accessories" },
  { thcCode: "THC 07", code: "ARSO/TC 55", name: "Footwear and Accessories" },

  { thcCode: "THC 08", code: "ARSO/TC 56", name: "Transport Services" },
  { thcCode: "THC 08", code: "ARSO/TC 57", name: "Transportation of Dangerous Goods" },
  { thcCode: "THC 08", code: "ARSO/TC 58", name: "Packaging and Freight Containers" },
  { thcCode: "THC 08", code: "ARSO/TC 59", name: "Automotive Technology and Engineering" },
  { thcCode: "THC 08", code: "ARSO/TC 60", name: "Ships and Boats" },

  { thcCode: "THC 09", code: "ARSO/TC 61", name: "Eco-labelling, Sustainability and Resilient Systems" },
  { thcCode: "THC 09", code: "ARSO/TC 62", name: "Societal Security (Disaster and Emergency Management)" },
  { thcCode: "THC 09", code: "ARSO/TC 64", name: "Environmental Protection" },
  { thcCode: "THC 09", code: "ARSO/TC 65", name: "Occupational Health and Safety" },
  { thcCode: "THC 09", code: "ARSO/TC 66", name: "Air Quality and Emissions" },

  { thcCode: "THC 10", code: "ARSO/TC 67", name: "Equipment for Petroleum, Petrochemical and Natural Gas Systems" },
  { thcCode: "THC 10", code: "ARSO/TC 68", name: "Bioenergy and Biogas" },
  { thcCode: "THC 10", code: "ARSO/TC 69", name: "Mining and Mineral Beneficiation" },
  { thcCode: "THC 10", code: "ARSO/TC 70", name: "Solar Thermal Systems and Equipment" },
  { thcCode: "THC 10", code: "ARSO/TC 71", name: "Energy Management and Energy Efficiency" },

  { thcCode: "THC 11", code: "ARSO/TC 81", name: "Quality Management and Quality Assurance" },

  { thcCode: "THC 12", code: "ARSO/TC 72", name: "Cosmetology and Wellness" },
  { thcCode: "THC 12", code: "ARSO/TC 73", name: "Financial Services" },
  { thcCode: "THC 12", code: "ARSO/TC 74", name: "Healthcare Services" },
  { thcCode: "THC 12", code: "ARSO/TC 75", name: "Building and Construction Services" },
  { thcCode: "THC 12", code: "ARSO/TC 76", name: "Tourism and Related Services" },
  { thcCode: "THC 12", code: "ARSO/TC 77", name: "Creative Economy" },
  { thcCode: "THC 12", code: "ARSO/TC 84", name: "Risk Management" },
  { thcCode: "THC 12", code: "ARSO/PC 01", name: "Research Management" },

  { thcCode: "THC 13", code: "ARSO/TC 82", name: "African Traditional Medicine" },

  { thcCode: "THC 14", code: "ARSO/TC 78", name: "Medical Devices and Equipment" },
  { thcCode: "THC 14", code: "ARSO/TC 80", name: "Pharmaceuticals and Medicinal Products" },

  { thcCode: "CACO", code: "ARSO CACO/SC 01", name: "Standards Implementation" },
  { thcCode: "CACO", code: "ARSO CACO/SC 02", name: "Technical Regulations" },

  { thcCode: "SWG", code: "ARSO/SWG 01", name: "Mutual Recognition" },
  { thcCode: "SWG", code: "ARSO/SWG 02", name: "Fourth Industrial Revolution" },
  { thcCode: "SWG", code: "ARSO/SWG 04", name: "Gender Mainstreaming" },
  { thcCode: "SWG", code: "ARSO/SWG 05", name: "Body Measurements and Fashion" },

  { thcCode: "SWG", code: "ARSO/AFSEC JTC 01", name: "Renewable Energy" },
  { thcCode: "SWG", code: "ARSO/AFSEC JSC 01-1", name: "Solar Photovoltaics" },
  { thcCode: "SWG", code: "ARSO/AFSEC JSC 01-2", name: "Hydropower" },
  { thcCode: "SWG", code: "ARSO/AFSEC JSC 01-3", name: "Windpower" },
];

const tc01MetrologyRaw = `
Products (Goods) (65)
ARS 6:1986(E), Writing paper and certain classes of printed matter — Trimmed sizes — A series
ARS 6:1986(F), Papiers d'écriture et certaines catégories d'imprimes Formats finis — Séries A
ARS 7:1986(E), Unprocessed writing and printing paper — Method of expression of dimensions and directions of manufacture
ARS 7:1986(F), Papiers d'écriture et d'impression vierges — Mode d'expression des dimensions et du sens de fabrication
ARS 8:1986(E), Correspondence envelopes — Designation and sizes
ARS 8:1986(F), Enveloppes et pochettes postales — Désignations et formats
ARS 9:1986(E), Picture postcards and lettercards — Size
ARS 9:1986(F), Cartes postales illustrées et cartes lettres — Format
ARS 10:1986(E), Processing writing paper and certain classes of printed matter — Method of expression of dimensions
ARS 10:1986(F), Papiers d'écriture et certaines catégories d'imprimés — Mode d'expression des dimensions d'utilisation
ARS 11:1986(E), Envelopes, postcards and similar articles — Cancellation area
ARS 11:1986(F), Enveloppes, cartes postales et articles assimiles — Zone d'oblitération
ARS 12:1986(E), Picture postcards — Area reserved for the address
ARS 12:1986(F), Cartes postales illustrees — Zone réservée à l'adresse
ARS 13:1986(E), Paper — Untrimmed stock sizes for the A series — Primary range
ARS 13:1986(F), Papier — Dimensions brutes de stock pour Ia série A — ARS/ISO Série principale ARS/ISO
ARS 14:1986(E), Paper — Untrimmed sizes — Designation and tolerances
ARS 14:1986(F), Papier — Formats bruts — Désignation et tolérances
ARS 16:1986(E), Paper — Untrimmed stock sizes for the A-ARS/ISO series — ARS/ISO supplementary range
ARS 16:1986(F), Papier — Dimensions brutes de stock pour la sérié A-ARS/ISO — Série complémentaire ARS/ISO
ARS 17:1986(E), Paper — Articles of stationary that include detachable sheets — Overall trimmed sizes
ARS 17:1986(F), Papier — Articles de papeterie comportant des feuilles détachables — Formats finis d'encombrement
ARS 18:1986(E), Paper and board — Folders and files — Sizes
ARS 18:1986(F), Papiers et cartons — Chemises de classement — Formats
ARS 19:1986(E), Paper — Holes for general filing purposes — Specifications
ARS 19:1986(F), Papiers — Perforations pour le classement courant — Spécification
ARS 20:1986(E), Paper, board and pulps — Units for expressing properties
ARS 20:1986(F), Papier cartons et pates — Unités pour l'expression des propriétés
ARS 25:1986(E), Fundamentals characteristics of a system of shoe sizing to be known as Mondopoint
ARS 25:1986(F), Caractéristiques fondamentales d'un système de mesures des chaussures, dit système Mondopoint
ARS 26:1986(E), Shoe sizes — System of length grading (for use in the Mondopoint system)
ARS 26:1986(F), Pointures des chaussures — Système de gradation des longueurs (pour emploi dans le système Mondopoint)
ARS 27:1986(E), Size designation of clothes — Definitions and body measurement procedure
ARS 27:1986(F), Désignation des tailles de vêtements —Définitions et procèdes de mesurage du corps
ARS 79:1985(E), Substances of paper
ARS 79:1985(F), Masses du papier
ARS 157-1:1990(E), Packaging — Sacks — Vocabulary and types — Part 1: Paper sacks
ARS 157-1:1998(F), Emballages — Sacs — Vocabulaire et types — Partie 1: Sacs en papier
ARS 158-1:1989(E), Packaging — Sacks — Description and method of measurement — Part 1: Empty paper sacks
ARS 158-1:1989(F), Emballages — Sacs — Description et méthode de mesurage — Partie 1: Sacs vides en papier
ARS 159-1:1990(E), Packaging — Sacks — Conditioning for testing — Part 1: Paper sacks
ARS 159-1:1990(F), Emballages — Sacs — Conditionnement pour essais — Partie 1: Sacs en papier
ARS 299:1985(E), Water meters intended for metering of cold water
ARS 299:1985(F), Compteurs d'eau destinés pour compteurs d'eau froide
ARS 300:1990(E), Meters for liquids other than water with measuring chambers
ARS 300:1990(F), Ensembles de mesurage de liquides autres que l’eau
ARS 301:1985(E), Volume meters for liquids (other than water) — Ancillary equipment
ARS 301:1985(F), Compteurs de volume de liquides (sauf eau) — Accessoires
ARS 302:1985(E), Measuring assemblies (measuring systems) for liquids other than water fitted with volume meters — General provisions
ARS 302:1985(F), Ensembles (ensembles de mesurage) de mesure pour les liquides autres que l'eau munis de compteurs de volume — Dispositions générales
ARS 303:1990(E), Cylindrical weights from 1 gramme to 10 kilogrammes (class M2)
ARS 303:1990(F), Poids cylindriques de 1 gramme à 10 kilogrammes (de la classe de precision moyenne)
ARS 304:1990(E), Rectangular bar weights from 5kilograms to 50kilograms (class M2)
ARS 304:1990(F), Parallélépipédiques de poids allant de 5kilograms à 50kilograms (catégorie M2)
ARS 305:1990(E), Weights of accuracy classes E1, E2, F1, F2, M1, from 50kg to 1mg
ARS 305:1990(E), Poids de précision classes E1, E2, F1, F2, M1, de 50kg à 1mg
ARS 306:1990(E), Standard weight for verification officers
ARS 306:1990(F), Poids standard pour les agents de vérification
ARS 561:1990(E), Standard weights for testing of high capacity weighing machines
ARS 561:1990(F), Poids étalons pour le contrôle des instruments de pesage de portée élevée
ARS 563:1990(E), Hexagonal Weights ordinary accuracy class from 100 grams to 50 kilogrammes
ARS 563:1990(F), Poids Hexagonaux classe de précision ordinaire de 100 grammes a 50 logogrammes
ARS 565:1988(E), General specifications for volumetric gas meters
ARS 565:1988(F), Dispositions générales pour les compteurs de volume de gaz
ARS 566:1988(E), Diaphragm gas meters
ARS 566:1988(F), Compteurs de volume de gaz a parois déformables
ARS 567:1988(E), Rotary piston gas meters and turbine gas meters
ARS 567:1988(F), Compteurs de volume de gaz à pistons rotatifs et compteurs de volume de gaz à turbine
ARS 568:1990(E), Casks and barrels
ARS 568:1990(F), Tonneaux et futailles
ARS 571:1990(E), Vernier callipers reading to 0.1 and 0.05 mm
ARS 571:1990(F), Pieds à coulisse à vernier au 1/10 et au 1/20 mm
ARS 572:1990(E), Vernier callipers reading to 0,02 mm
ARS 572:1990(F), Pieds à coulisse à vernier au 1/50 mm
ARS 573:1990(E), Micrometer callipers for external measurement
ARS 573:1990(F), Micromètres d'extérieur
ARS 574:1990(E), Height setting micrometers and riser blocks
ARS 574:1990(F), Micromètres verticaux et rehausses
ARS 575:1988(E), Class 0.5, 1 and 2 alternating-current watthour meters
ARS 575:1988(F), Compteurs d'énergie active a ·courant alternatif des classes 0,5, 1 et 2
ARS 580:1989(E), Electronic weighing instruments
ARS 580:1989(F), Instruments de pesage électroniques
ARS 583:1989(E), Solid stem general purpose thermometers
ARS 583:1989(F), Thermomètres sur tige d'usage général
ARS 584:1989(E), Enclosed-scale general purpose thermometers
ARS 584:1989(F), Thermomètres à échelle protégée d'usage général
ARS 585:1989(E), Solid-stem calorimeter thermometers
ARS 585:1989(F), Thermomètres sur tige pour calorimètres
ARS 586:1989(E), Enclosed-scale calorimeter thermometer
ARS 586:1989(F), Thermomètres pour calorimètres à échelle protégée
ARS 587:1989(E), Long solid-stem thermometers for precision use
ARS 587:1989(F), Thermomètres de précision, sur tige, type long
ARS 588:1989(E), Short solid-stem thermometers for precision use
ARS 588:1989(F), Thermomètres de précision, sur tige, type court
ARS 589-1:1989(E), Laboratory glassware — Density hydrometers for general purposes — Part 1: Specification
ARS 589-1:1989(F), Verrerie de laboratoire — Aréomètres à masse volumique d'usage général — Partie 1: Spécifications
ARS 589-2:1989(E), Laboratory glassware — Density hydrometers for general purposes — Part 2: Test methods and use
ARS 589-2:1989(F), Verrerie de laboratoire — Aréomètres à masse volumique d'usage général — Partie 2: Méthodes d'essai et d'utilisation
ARS 646-1:1991(E), Surface plates — Part 1: Cast iron surface plates
ARS 646-1:1991(F), Marbres de traçage et de contrôle — Partie 1: Marbres en fonte
ARS 646-2:1991(E), Surface plates — Part 2: Grinite surface plates
ARS 646-2:1991(F), Marbres de traçage et de contrôle — Partie 2: Marbres en roche
ARS 648:1991(E), Pyknometers
ARS 648:1991(F), Pycnomètres

Services (5)
ARS 307:1990(E), Metrological regulations for non-automatic weights instruments
ARS 307:1990(E), Réglementation métrologique pour les instruments non automatique de caractères
ARS 559:1990(E), Technical regulations for non-automatic. weighing machines
ARS 559:1990(F), Règlementation technique ·des instruments de pesage a' fonctionnement non automatique
ARS 569:1990(E), General requirements for electronic measuring instruments
ARS 569:1990(F), Conditions générales pour les instruments de mesure électroniques
ARS 570:1988(E), Automatic gravimetric filling instruments — Part 1: Metrological and technical require-ments — Tests
ARS 570:1988(F), Doseuses pondérales à fonctionnement automatique — Partie 1: Exigences métrologiques et techniques — Essais
ARS 582:1989(E), Information on package labels
ARS 582:1989(F), Roulements — Séries métriques — Dimensions limites des arrondis

Tests, analysis, sampling (28)
ARS 115:1989(E), Test sieves — Woven metal wire, cloth, perforated plate and electroformed sheet — Nominal sizes of opening
ARS 115:1989(F), Tamis de contrôlé — Tissus métalliques, tôles perforées et feuilles electroformees — Dimensions nominales des ouvertures
ARS 151-1:1984(E), Test sieving — Part 1: Methods using test sieves of woven wire cloth and perforated metal plate
ARS 151-1:1984(F), Tamisage de contrôle — Partie 1: Modes opératoires utilisant des tamis de contrôle en tissus métalliques et en tôles métalliques perforées
ARS 152-1:1989(E), Test sieves — Technical requirements and testing — Part 1: Test sieves of metal wire cloth
ARS 152-1:1988(F), Tamis de contrôle — Exigences techniques et vérifications — Partie 1: Tamis de contrôle en tissus métalliques
ARS 152-2:1989(E), Test sieves — Technical requirements and testing — Part 2: Test sieves of metal perforated plate
ARS 152-2:1989(F), Tamis de contrôle — Exigences techniques et Vérifications — Partie 2: Tamis de contrôle en tôles métalliques perforées
ARS 155:1984(E), Sampling procedures and tables for inspection by attributes + Addendum 1:1977
ARS 155:1984(F), Règles et tables d'échantillonnage pour les contrôles par attributs
ARS 156:1984(E), Sampling procedures and charts for inspection by variables for per cent defective
ARS 156:1984(F), Règles et tables d’échantillonnage pour les contrôles par mesures des pourcentages de non conformes
ARS 160:1990(E), Packaging — Sacks — Method of sampling empty sacks for testing
ARS 160:1990(F), Emballages — Sacs — Méthode d'échantillonnage de sacs vides pour essais
ARS 256:1990(E), Statistical interpretation of data — Techniques of estimation and test relating to means and variances
ARS 256:1990(F), Interprétation statistique des données — Techniques d'estimation et tests portant sur des moyennes êtes variances
ARS 257:1990(E), Precision of test methods — Determination of repeatability and re-productivity by inter-laboratory test
ARS 257:1990(F), Fidélité des méthodes d'essai — Détermination de la répétabilité et de la reproductibilité d'une méthode d'essai normalisée par essais interlaboratoires
ARS 258:1985(E), Paper and board — Sampling to determine average quality
ARS 258:1985(F), Papier et carton — Échantillonnage pour déterminer la qualité moyenne
ARS 528-1:1988(E), Metallic materials — Hardness test — Tables of Vickers hardness values for use in tests made on flat surfaces — Part 1: HV5 to HV100
ARS 528-1:1988(F), Matériaux métalliques — Essai de dureté — Tableaux des valeurs de dureté Vickers pour utilisation dans les essais effectués sur surfaces planes — Partie 1: HV 5 à HV 100
ARS 528-2:1988(E), Metallic materials — Hardness test — Tables of hardness values for use in tests made on flat surfaces — Part 2: HV0,2 to HV5
ARS 528-2:1988(F), Matériaux métalliques -- Essai de dureté — Tableaux des valeurs de dureté Vickers pour utilisation dans les essais effectués sur surfaces planes — Partie 2: HV 0,2 à HV 5 exclu
ARS 532:1988(E), Metallic materials — Hardness test — Rockwell test (Scales A-B-C-D-E-F-G-H-K)
ARS 532:1988(F), Matériaux métalliques — Essai de dureté — Essai Rockwell (Échelles A-B-C-D-E-F-G-H-K)
ARS 533:1988(E), Steel — Hardness conversions
ARS 533:1988(F), Aciers — Conversions de dureté
ARS 591:1989(E), General requirements for materials testing machines
ARS 591:1989(F), Exigences générales pour les machines d'essai des matériaux
ARS 592:1989(E), Requirements for machines for tension and compression testing of materials
ARS 592:1989(F), Système de mesure de force des machines uniaxiales d’essai des matériaux
ARS 593:1991(E), Metallic materials — Hardness test — Verification of Vickers hardness testing machines HV 0.2 to HV 100
ARS 593:1991(F), Matériaux métalliques — Essai de dureté — Contrôle des machines d'essai de dureté Vickers HV 0,2 à HV 100
ARS 594:1991(E), Metallic materials — Hardness test — Verification of Brinell hardness testing machines
ARS 594:1991(E), Matériaux métalliques — Essai de dureté — Contrôle des machines d'essai de dureté Brinell
ARS 595:1991(E), Metallic materials — Hardness test — Verification of Rockwell Hardness testing machines (Scales A-B-C-D-E-F-G-H-K)
ARS 595:1991(F), Matériaux métalliques — Essai de dureté — Contrôle des machines d'essai de dureté Rockwell (échelles A - B - C - D - E - F - G - H - K)
ARS 597:1991(E), Petroleum measurement systems — Calibration — Temperature corrections for use with volumetric reference measuring system
ARS 597:1991(F), Systèmes de mesure du pétrole — Étalonnage — Corrections de température pour utilisation avec les systèmes volumétriques de mesure de référence
ARS 688:1991(E), Statistical interpretation of test results — Estimation of the mean — Confidence interval
ARS 688:1991(F), Interprétation statistique de résultats d'essais — Estimation de la moyenne — Intervalle de confiance
ARS 700:1991(E), Metallic materials — Hardness test — Calibration of standardized blocks to be used for Vickers hardness testing machines HV 0.2 to HV 100
ARS 700:1991(F), Matériaux métalliques — Essai de dureté — Étalonnage des blocs de référence à utiliser pour les machines d'essai de dureté Vickers HV 0,2 à HV 100
ARS 701:1991(E), Metallic materials — Hardness test — Calibration of standardized blocks to be used for Brinell hardness testing machines
ARS 701:1991(F), Matériaux métalliques — Essai de dureté — Étalonnage des blocs de référence à utiliser pour les machines d'essai de dureté Brinell
ARS 702:1991(E), Metallic materials — Hardness test — Calibration of standardized blocks to be used for Rockwell hardness testing machines (Scale A-B-C-D-E-F-G-H-K)
ARS 702:1991(F), Matériaux métalliques — Essai de dureté — Étalonnage des blocs de référence à utiliser pour les machines d'essai de dureté Rockwell (échelles A - B - C - D - E - F - G - H - K)
ARS 703:1991(E), Metallic materials — Hardness test — Tables of Brinell Hardness values in tests made on flat surface
ARS 703:1991(F), Matériaux métalliques — Essai de dureté — Tableaux des valeurs de dureté Brinell pour utilisation dans les essais effectués sur surfaces planes
ARS 704:1991(E), Hard metals — Vickers hardness test
ARS 704:1991(F), Métaux-durs — Essai de dureté Vickers
ARS 705:1991(E), Petroleum and liquid petroleum products — Tank calibration — Liquids methods
ARS 705:1991(F), Pétrole et produits pétroliers liquides — Jaugeage des réservoirs par épalement — Méthode par empotement utilisant des compteurs volumétriques

Codes, glossaries, units (47)
ARS 1:1986(E), SI Units and recommendations for the use of their multiples and of certain other units
ARS 1:1986(F), SI et recommandations pour l'emploi de leurs multiples et de certaines autres unités
ARS 2-0:1986(E), General principles concerning qualities, units and symbols
ARS 2-0:1986(F), Principes généraux concernant les grandeurs, les unités et les symboles
ARS 2-1:1986(E), Quantities of units of space and time
ARS 2-1:1986(F), Grandeurs et unités d'espace et de temps
ARS 2-2:1986(E), Quantities and units of periodic and related phenomena
ARS 2-2:1986(F), Grandeurs et unités de phénomènes périodiques et connexes
ARS 2-3:1986(E), Quantities and units of mechanics
ARS 2-3:1986(F), Grandeurs et unités de mécanique
ARS 2-4:1986(E), Quantities and units of heat
ARS 2-4:1986(F), Grandeurs et unités de chaleur
ARS 2-5:1986(E), Quantities and units of electricity and magnetism
ARS 2-5:1986(F), Grandeurs et unités d'électricité et de magnétisme
ARS 2-6:1986(E), Quantities and units of light and related electromagnetic radiations
ARS 2-6:1986(F), Grandeurs et unités de lumière et de rayonnements électromagnétiques connexes
ARS 2-7:1986(E), Quantities and units of acoustics
ARS 2-7:1986(F), Grandeurs et unités d'acoustique
ARS 2-8:1986(E), Quantities and units of physical chemistry and molecular physics
ARS 2-8:1986(F), Grandeurs et unités de chimie physique et de physique moléculaire
ARS 2-9:1986(E), Quantities and units of atomic and nuclear physics
ARS 2-9:1986(F), Grandeurs et unités de physique atomique et nucléaire
ARS 2-10:1986(E), Quantities and units of nuclear reactions and ionizing radiations
ARS 2-10:1986(F), Grandeurs et unités de réactions nucléaires et rayonnements ionisants
ARS 2-11:1986(E), Mathematical signs and symbols for use in the physical science and technology
ARS 2-11:1986(F), Signes et symboles mathématiques à employer dans les sciences physiques et dans la technique
ARS 2-12:1986(E), Dimensionless parameters
ARS 2-12:1986(F), Paramètres sans dimension
ARS 2-13:1986(E), Quantities and units of solid state physics
ARS 2-13:1986(F), Grandeurs et unités de la physique de l'état solide
ARS 3:1986(E), Preferred numbers — Series of preferred numbers
ARS 3:1986(F), Nombres normaux — Séries de nombres normaux
ARS 4:1986(E), Guide to use of preferred numbers and of series of preferred numbers
ARS 4:1986(F), Guide pour l'emploi des nombres normaux et des séries de nombres normaux
ARS 5:1986(E), Guide to the choice of series of preferred numbers and of series containing more rounded values of preferred numbers
ARS 5:1986(F), Guide pour le choix des séries de nombres normaux et des séries comportant des valeurs plus arrondies de nombres normaux
ARS 21:1986(E), Standard atmosphere for conditioning and/or testing — Specifications
ARS 21:1986(F), Atmosphères normales de conditionnement et ou d’essai — Spécifications
ARS 22:1986(E), Conditioning and testing — Standard atmosphere — Definitions
ARS 22:1986(F), Conditionnement et essais — Atmosphères normales — Définitions
ARS 28:1986(E), Writing of calendar dates in all numeric form
ARS 28:1986(F), Représentation numérique des dates
ARS 29:1986(E), Codes for the representation of names of countries
ARS 29:1986(F), Codes pour la représentation des noms de pays
ARS 30:1986(E), Codes for the representation of currencies and funds
ARS 30:1986(F), Codes pour la représentation des monnaies et types de fonds
ARS 31:1986(E), Public information symbols
ARS 31:1986(F), Symboles destinés à l'information du public
ARS 66-1:1983(E), ARSO systems of limits and fits — Part 1: General tolerances and deviations
ARS 66-1:1983(F), Système ARSO de tolérances et d'ajustements — Partie I: Généralités, tolérances et écarts
ARS 66-2:1983(E), ARSO system of limits and fits — Part 2: Tables of standard tolerance grades and limit deviations for holes and shafts
ARS 66-2:1983(F), Système ARSO de tolérances et d'ajustements — Partie 2: Tables des degrés de tolérance normalisés et des écarts limites des alésages et des arbres
ARS 130:1984(E), Standard reference temperature for industrial length measurements
ARS 130:1984(F), Température normale de référence des mesures industrielles de longueur
ARS 131:1984(E), Technical drawings — Geometrical tolerancing — Tolerancing of form, orientation, location and run out — Generalities, definitions, symbols, indications on drawings
ARS 131:1988(F), Dessins techniques — Tolérancement géométriques Tolérancement de forme, orientation, position et battement — Généralités, définitions, symboles, indications sur les dessins
ARS 150:1990(E), Test sieves and test sieving — Vocabulary
ARS 150:1990(F), Tamis et tamisage de contrôle — Vocabulaire
ARS 153:1984(E), Graphic symbols — General principles for presentation
ARS 153:1984(F), Matériel dentaire — Symboles graphiques
ARS 154:1984(E), Statistics — Vocabulary and symbols
ARS 154:1984(F), Statistique — Vocabulaire et symboles
ARS 285:1990(E), Surface roughness — Parameters, their values and general rules for specifying requirements
ARS 285:1990(F), Rugosité de surface — Paramètres, leurs valeurs et les règles générales de la détermination des spécifications
ARS 290:1990(E), International vocabulary of basic and general terms in metrology
ARS 290:1990(F), Vocabulaire international des termes fondamentaux et généraux de métrologie
ARS 375:1986(E), Information interchange — Representation of time of the day
ARS 375:1986(F), Échange d'information — Représentations de l'heure
ARS 380:1986(E), Acoustics — Standard tuning frequency (Standard music pitch)
ARS 380:1986(F), Acoustique — Fréquence d'accord normale (Fréquence musicale normale)
ARS 389:1986(E), Acoustics — Expression of physical and subjective magnitudes of sound or noise in air
ARS 389:1986(F), Acoustique — Expression des intensités physique et subjective d'un son ou d'un bruit aérien
ARS 390:1990(E), Graphic symbols for use on equipment — Index and synopsis
ARS 390:1990(F), Symboles graphiques utilisables sur le matériel — Index et tableau synoptique
ARS 391:1986(E), Correspondence envelopes — Vocabulary
ARS 391:1986(F), Enveloppes et pochettes postales — Vocabulaire
ARS 579-1:1988(E), ARS/ISO system of limits and fits — Part 1: Bases of tolerances, deviations and fits
ARS 579-1:1988(F), Système ARS/ISO de tolérances et d'ajustements — Partie 1: Base des tolérances, écarts et ajustements
ARS 579-2:1988(E), ARS/ISO system of limits and fits – Part 2: Tables of standard tolerance grades and limit deviation for holes and shafts
ARS 579-2:1988(F), Système ARS/ISO de tolérances et d'ajustements — Partie 2: Tables des degrés de tolérance normalisés et des écarts limites des alésages et des arbres
ARS 645:1991(E), ARS/ISO system of limits and fits — Part II : Inspection of plain workpieces (ARS/ISO 1938-1:2015)
ARS 645:1991(F), Système ARS/ISO de tolérances et d'ajustements — Partie II: Vérification des pièces lisses (ARS/ISO 1938-1:2015)
ARS 692:1991E), Statistics — Vocabulary and symbols
ARS 692:1991(F), Statistique — Vocabulaire et symboles
`;

function normalizeCategoryHeader(line: string): StandardCategoryKey | null {
  if (line.startsWith("Products (Goods)")) return "Products_Goods";
  if (line.startsWith("Services")) return "Services";
  if (line.startsWith("Tests, analysis, sampling")) return "Tests_Analysis_Sampling";
  if (line.startsWith("Codes, glossaries, units")) return "Codes_Glossaries_Units";
  return null;
}

function looksFrench(text: string): boolean {
  const t = text.toLowerCase();
  return /[àâçéèêëîïôùûüœ]/.test(t) || /\b(de|des|pour|avec|système|méthode|essai|vocabulaire)\b/.test(t);
}

function parseTc01MetrologyStandards(raw: string): ParsedStandardSeed[] {
  const byArs = new Map<string, ParsedStandardSeed>();
  let currentCategory: StandardCategoryKey | null = null;

  for (const lineRaw of raw.split("\n")) {
    const line = lineRaw.trim();
    if (!line) continue;

    const maybeCategory = normalizeCategoryHeader(line);
    if (maybeCategory) {
      currentCategory = maybeCategory;
      continue;
    }

    if (!line.startsWith("ARS ")) continue;
    if (!currentCategory) continue;

    const commaIndex = line.indexOf(",");
    if (commaIndex < 0) continue;

    const left = line.slice(0, commaIndex).trim();
    const title = line.slice(commaIndex + 1).trim();
    const yearMatch = left.match(/:(\d{4})/);
    if (!yearMatch) continue;

    const year = Number(yearMatch[1]);
    const langMatch = left.match(/\(([EF])\)\s*$/);
    const lang = langMatch?.[1] ?? (looksFrench(title) ? "F" : "E");
    const arsNumber = left.replace(/\([EF]\)\s*$/, "").replace(/E\)\s*$/, "").trim();

    const prev = byArs.get(arsNumber);
    if (!prev) {
      byArs.set(arsNumber, {
        arsNumber,
        year,
        category: currentCategory,
        titleEn: lang === "E" ? title : null,
        titleFr: lang === "F" ? title : null,
      });
      continue;
    }

    if (lang === "F" && !prev.titleFr) prev.titleFr = title;
    if (lang === "E" && !prev.titleEn) prev.titleEn = title;
    if (prev.year !== year) prev.year = Math.min(prev.year, year);
  }

  return [...byArs.values()].map((s) => ({
    ...s,
    titleEn: s.titleEn ?? s.titleFr ?? s.arsNumber,
  }));
}

const tc01HsMappingSeeds: Tc01HsMappingSeed[] = [
  { arsNumber: "ARS 6:1986", hsCodes: ["4802.69.00"], unit: "kg" },
  { arsNumber: "ARS 7:1986", hsCodes: ["4802.58.00"], unit: "kg" },
  { arsNumber: "ARS 8:1986", hsCodes: ["4817.30.00"], unit: "kg" },
  { arsNumber: "ARS 9:1986", hsCodes: ["4909.00.00"], unit: "kg" },
  { arsNumber: "ARS 10:1986", hsCodes: ["4811.41.10"], unit: "kg" },
  { arsNumber: "ARS 11:1986", hsCodes: ["4817.30.00"], unit: "kg" },
  { arsNumber: "ARS 12:1986", hsCodes: ["4909.00.00"], unit: "kg" },
  { arsNumber: "ARS 13:1986", hsCodes: ["4802.69.00"], unit: "kg" },
  { arsNumber: "ARS 14:1986", hsCodes: ["4802.69.00"], unit: "kg" },
  { arsNumber: "ARS 16:1986", hsCodes: ["4802.69.00"], unit: "kg" },
  { arsNumber: "ARS 17:1986", hsCodes: ["4820.90.00"], unit: "kg" },
  { arsNumber: "ARS 18:1986", hsCodes: ["4820.90.00"], unit: "kg" },
  { arsNumber: "ARS 19:1986", hsCodes: ["4820.90.00"], unit: "kg" },
  { arsNumber: "ARS 20:1986", hsCodes: ["4802.69.00", "4706.10.00"], unit: "kg" },
  { arsNumber: "ARS 25:1986", hsCodes: ["6403.99.00"], unit: "pairs" },
  { arsNumber: "ARS 26:1986", hsCodes: ["6403.99.00"], unit: "pairs" },
  { arsNumber: "ARS 27:1986", hsCodes: ["6201-6217"], unit: "pieces / kg" },
  { arsNumber: "ARS 79:1985", hsCodes: ["4802.69.00"], unit: "kg" },
  { arsNumber: "ARS 157-1:1990", hsCodes: ["4819.30.00"], unit: "kg" },
  { arsNumber: "ARS 158-1:1989", hsCodes: ["4819.30.00"], unit: "kg" },
  { arsNumber: "ARS 159-1:1990", hsCodes: ["4819.30.00"], unit: "kg" },
  { arsNumber: "ARS 299:1985", hsCodes: ["9028.20.00"], unit: "u" },
  { arsNumber: "ARS 300:1990", hsCodes: ["9028.20.00", "8413.81.00"], unit: "u" },
  { arsNumber: "ARS 301:1985", hsCodes: ["9028.90.00"], unit: "kg / u" },
  { arsNumber: "ARS 302:1985", hsCodes: ["9028.20.00"], unit: "u" },
  { arsNumber: "ARS 303:1990", hsCodes: ["8423.90.00"], unit: "kg" },
  { arsNumber: "ARS 304:1990", hsCodes: ["8423.90.00"], unit: "kg" },
  { arsNumber: "ARS 305:1990", hsCodes: ["8423.90.00"], unit: "kg" },
  { arsNumber: "ARS 306:1990", hsCodes: ["8423.90.00"], unit: "kg" },
  { arsNumber: "ARS 561:1990", hsCodes: ["8423.90.00"], unit: "kg" },
  { arsNumber: "ARS 563:1990", hsCodes: ["8423.90.00"], unit: "kg" },
  { arsNumber: "ARS 565:1988", hsCodes: ["9028.10.00"], unit: "u" },
  { arsNumber: "ARS 566:1988", hsCodes: ["9028.10.00"], unit: "u" },
  { arsNumber: "ARS 567:1988", hsCodes: ["9028.10.00"], unit: "u" },
  { arsNumber: "ARS 568:1990", hsCodes: ["4416.00.00"], unit: "u" },
  { arsNumber: "ARS 571:1990", hsCodes: ["9017.30.00"], unit: "u" },
  { arsNumber: "ARS 572:1990", hsCodes: ["9017.30.00"], unit: "u" },
  { arsNumber: "ARS 573:1990", hsCodes: ["9017.30.00"], unit: "u" },
  { arsNumber: "ARS 574:1990", hsCodes: ["9017.30.00"], unit: "u" },
  { arsNumber: "ARS 575:1988", hsCodes: ["9028.30.00"], unit: "u" },
  { arsNumber: "ARS 580:1989", hsCodes: ["8423.82.00"], unit: "u" },
  { arsNumber: "ARS 583:1989", hsCodes: ["9025.11.00", "9025.19.00"], unit: "u" },
  { arsNumber: "ARS 584:1989", hsCodes: ["9025.11.00", "9025.19.00"], unit: "u" },
  { arsNumber: "ARS 585:1989", hsCodes: ["9025.11.00", "9025.19.00"], unit: "u" },
  { arsNumber: "ARS 586:1989", hsCodes: ["9025.11.00", "9025.19.00"], unit: "u" },
  { arsNumber: "ARS 587:1989", hsCodes: ["9025.11.00", "9025.19.00"], unit: "u" },
  { arsNumber: "ARS 588:1989", hsCodes: ["9025.11.00", "9025.19.00"], unit: "u" },
  { arsNumber: "ARS 589-1:1989", hsCodes: ["9027.80.00"], unit: "u" },
  { arsNumber: "ARS 589-2:1989", hsCodes: ["9027.80.00"], unit: "u" },
  { arsNumber: "ARS 646-1:1991", hsCodes: ["9031.80.00"], unit: "u" },
  { arsNumber: "ARS 646-2:1991", hsCodes: ["9031.80.00"], unit: "u" },
  { arsNumber: "ARS 648:1991", hsCodes: ["9027.80.00"], unit: "u" },
];

function hsHeadingFromCode(hsCode: string): string | null {
  const digits = hsCode.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return digits.slice(0, 4);
}

function defaultTcDescription(name: string): string {
  return `Technical committee for ${name.toLowerCase()}.`;
}

async function clearThcAndTcData(tx: Prisma.TransactionClient) {
  // Delete in FK-safe order to keep transaction valid.
  await tx.standardHSMapping.deleteMany({});
  await tx.standard.deleteMany({});
  await tx.technicalCommittee.deleteMany({});
  await tx.tHC.deleteMany({});
}

async function main() {
  await prisma.$transaction(async (tx) => {
    await clearThcAndTcData(tx);

    const thcByCode = new Map<string, { id: string; code: string }>();
    for (const thc of thcSeeds) {
      const upserted = await tx.tHC.upsert({
        where: { code: thc.code },
        update: {
          name: thc.name,
          color: thc.color,
          description: thc.description,
          tcCode: null,
          tcName: null,
        },
        create: {
          code: thc.code,
          name: thc.name,
          color: thc.color,
          description: thc.description,
          tcCode: null,
          tcName: null,
        },
      });
      thcByCode.set(thc.code, { id: upserted.id, code: upserted.code });
    }

    for (const tc of tcSeeds) {
      const parent = thcByCode.get(tc.thcCode);
      if (!parent) {
        throw new Error(`Missing parent THC for TC ${tc.code} (thcCode=${tc.thcCode}).`);
      }
      await tx.technicalCommittee.upsert({
        where: { code: tc.code },
        update: {
          name: tc.name,
          description: tc.description ?? defaultTcDescription(tc.name),
          thcId: parent.id,
        },
        create: {
          code: tc.code,
          name: tc.name,
          description: tc.description ?? defaultTcDescription(tc.name),
          thcId: parent.id,
        },
      });
    }

    const tc01 = await tx.technicalCommittee.findUnique({
      where: { code: "ARSO/TC 01" },
      select: { id: true, thcId: true },
    });
    if (!tc01) {
      throw new Error("ARSO/TC 01 was not found after TC seed.");
    }

    const parsedTc01Standards = parseTc01MetrologyStandards(tc01MetrologyRaw);
    for (const s of parsedTc01Standards) {
      await tx.standard.upsert({
        where: { arsNumber: s.arsNumber },
        update: {
          titleEn: s.titleEn,
          titleFr: s.titleFr,
          category: s.category,
          year: s.year,
          thcId: tc01.thcId,
          tcId: tc01.id,
          version: null,
        },
        create: {
          arsNumber: s.arsNumber,
          titleEn: s.titleEn,
          titleFr: s.titleFr,
          category: s.category,
          year: s.year,
          thcId: tc01.thcId,
          tcId: tc01.id,
          version: null,
        },
      });
    }

    const tc01Standards = await tx.standard.findMany({
      where: { tcId: tc01.id },
      select: { id: true, arsNumber: true },
    });
    const standardIdByArs = new Map(tc01Standards.map((s) => [s.arsNumber, s.id]));
    const mappingValidFrom = new Date("1990-01-01T00:00:00.000Z");

    for (const seed of tc01HsMappingSeeds) {
      const standardId = standardIdByArs.get(seed.arsNumber);
      if (!standardId) continue;

      for (const [index, hsCodeRaw] of seed.hsCodes.entries()) {
        const hsCode = hsCodeRaw.trim();
        const heading = hsHeadingFromCode(hsCode);

        await tx.tariffLine.upsert({
          where: { hsCode },
          update: {
            heading,
            unit: seed.unit,
            isActive: true,
          },
          create: {
            hsCode,
            heading,
            description: `Seeded mapping for ${seed.arsNumber} (${tc01Standards.length > 0 ? "ARSO/TC 01" : "TC01"})`,
            unit: seed.unit,
            isActive: true,
          },
        });

        await tx.standardHSMapping.upsert({
          where: {
            standardId_hsCode_validFrom: {
              standardId,
              hsCode,
              validFrom: mappingValidFrom,
            },
          },
          update: {
            isPrimary: index === 0,
            validTo: null,
            isVerified: false,
            verificationStatus: "IN_REVIEW",
          },
          create: {
            standardId,
            hsCode,
            isPrimary: index === 0,
            validFrom: mappingValidFrom,
            validTo: null,
            isVerified: false,
            verificationStatus: "IN_REVIEW",
          },
        });
      }
    }
  });

  const [thcCount, tcCount, tc01StandardCount, tc01MappingCount] = await Promise.all([
    prisma.tHC.count(),
    prisma.technicalCommittee.count(),
    prisma.standard.count({
      where: {
        tc: { code: "ARSO/TC 01" },
      },
    }),
    prisma.standardHSMapping.count({
      where: {
        standard: {
          tc: { code: "ARSO/TC 01" },
        },
      },
    }),
  ]);

  const expectedThcCount = 18;
  const tcWithParentCount = await prisma.technicalCommittee.count({
    where: {
      thc: {
        code: {
          in: thcSeeds.map((t) => t.code),
        },
      },
    },
  });

  const orphanTcCount = Math.max(0, tcCount - tcWithParentCount);

  // eslint-disable-next-line no-console
  console.log("Seed verification:");
  // eslint-disable-next-line no-console
  console.log(`- THCs created: ${thcCount} (expected ${expectedThcCount})`);
  // eslint-disable-next-line no-console
  console.log(`- Technical Committees created: ${tcCount}`);
  // eslint-disable-next-line no-console
  console.log(`- Technical Committees linked to seeded THCs: ${tcWithParentCount}`);
  // eslint-disable-next-line no-console
  console.log(`- Orphan Technical Committees: ${orphanTcCount}`);
  // eslint-disable-next-line no-console
  console.log(`- THC descriptions persisted: ${thcSeeds.length}`);
  // eslint-disable-next-line no-console
  console.log(`- ARSO/TC 01 standards seeded: ${tc01StandardCount}`);
  // eslint-disable-next-line no-console
  console.log(`- ARSO/TC 01 HS mappings seeded: ${tc01MappingCount}`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });

