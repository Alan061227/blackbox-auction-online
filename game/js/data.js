// === 黑箱竞拍 · 数据定义 ===

const RARITY = {
  common:    { name: '普通', color: '#a79c88', weight: 5, mult: 1.0 },
  uncommon:  { name: '精良', color: '#7f8c72', weight: 4, mult: 1.4 },
  rare:      { name: '稀有', color: '#78858a', weight: 3, mult: 2.2 },
  epic:      { name: '史诗', color: '#8a7380', weight: 2, mult: 3.8 },
  legendary: { name: '传说', color: '#b59258', weight: 1, mult: 7.0 },
};

const CATEGORIES = {
  porcelain: { name: '瓷器', code: 'PRC' },
  painting:  { name: '字画', code: 'ART' },
  jade:      { name: '玉器', code: 'JDE' },
  bronze:    { name: '青铜', code: 'BRZ' },
  jewelry:   { name: '珠宝', code: 'JWL' },
  book:      { name: '古籍', code: 'DOC' },
  tactical:  { name: '战术装备', code: 'TAC' },
  electronics:{ name: '电子产品', code: 'ELE' },
  luxury:    { name: '奢侈品', code: 'LUX' },
  industrial:{ name: '工业设备', code: 'IND' },
  junk:      { name: '杂物', code: 'MSC' },
  special:   { name: '特殊藏品', code: 'SPC' },
};

// items: [id, name, category, rarity, baseValue, desc]
const ITEMS = [
  ['porcelain_blue_vase','青花缠枝莲纹瓶','porcelain','rare', 6000 ,'釉色清亮，纹饰流畅，底款清晰。'],
  ['porcelain_ru_ware','汝窑天青釉洗','porcelain','legendary', 32000 ,'雨过天青云破处，存世稀少。'],
  ['porcelain_famille_rose','粉彩百花不落地瓶','porcelain','epic', 14000 ,'百花争艳，粉彩繁复，官窑气象。'],
  ['porcelain_doucai_cup','斗彩鸡缸杯','porcelain','legendary', 35000 ,'成化斗彩，鸡缸杯为瓷中至尊。'],
  ['porcelain_longquan','龙泉青瓷瓶','porcelain','rare', 5000 ,'梅子青釉，温润如玉。'],
  ['porcelain_enamel','珐琅彩赏瓶','porcelain','epic', 18000 ,'珐琅彩绘，宫廷御制风格。'],
  ['painting_landscape','山水立轴','painting','rare', 4500 ,'笔墨苍劲，山势雄奇。'],
  ['painting_calligraphy','名家书法横幅','painting','epic', 11000 ,'行云流水，笔力千钧。'],
  ['painting_bird_flower','花鸟工笔画','painting','uncommon', 2200 ,'设色雅致，栩栩如生。'],
  ['painting_oil','西洋风景油画','painting','uncommon', 2500 ,'光影细腻，笔触厚重。'],
  ['painting_woodblock','木刻版画','painting','common', 800 ,'刀法流畅，黑白分明。'],
  ['jade_ring','白玉扳指','jade','rare', 5500 ,'玉质细腻，包浆温润。'],
  ['jade_bangle','翡翠玉镯','jade','epic', 16000 ,'水头足，色阳绿，圈口规整。'],
  ['jade_pendant','玉饰残件','jade','uncommon', 2400 ,'玉饰残件三件，雕工残存，玉质通透。'],
  ['jade_cabbage','翡翠白菜摆件','jade','legendary', 30000 ,'巧色天成，叶片分明，传为馆藏级。'],
  ['jade_hetian','和田玉雕件','jade','rare', 7500 ,'羊脂白，油润细腻。'],
  ['jade_seal','和田玉玺','jade','legendary', 35000 ,'玉质绝佳，印钮威严，疑似宫廷旧物。'],
  ['jade_ruyi','翡翠如意','jade','epic', 13000 ,'整料雕琢，寓意吉祥。'],
  ['bronze_ding','青铜圆鼎','bronze','legendary', 28000 ,'圆腹三足，双耳外撇，纹饰狞厉，商周遗风。'],
  ['bronze_sword','青铜长剑','bronze','epic', 9500 ,'剑身修长，刃口犹锋，青铜剑典型形制。'],
  ['bronze_mask','青铜纵目面具','bronze','epic', 14000 ,'造型诡谲，古蜀文明之谜。'],
  ['bronze_bells','青铜编钟','bronze','legendary', 34000 ,'音律精准，钟体完好，成套罕见。'],
  ['bronze_gui','青铜簋','bronze','rare', 7000 ,'腹饰饕餮，圈足有铭。'],
  ['jewelry_diamond_ring','钻戒','jewelry','epic', 12500 ,'克拉数可观，切工精湛。'],
  ['jewelry_ruby','红宝石原石','jewelry','rare', 9000 ,'紫红色晶体原石，未经切割打磨。'],
  ['jewelry_sapphire','蓝宝石雕鱼','jewelry','rare', 6000 ,'蓝色宝石雕成鱼形，寓意年年有余。'],
  ['jewelry_pearl','珍珠项链','jewelry','uncommon', 2800 ,'珠圆玉润，光泽柔和。'],
  ['jewelry_gold','黄金首饰套组','jewelry','rare', 4800 ,'足金打造，工艺精细。'],
  ['jewelry_emerald','祖母绿原石','jewelry','epic', 19000 ,'绿色晶体原石，包裹体自然。'],
  ['jewelry_agate','玛瑙摆件','jewelry','common', 500 ,'纹理清晰，色泽温润。'],
  ['book_ancient','古籍函套','book','rare', 3800 ,'织锦函套，包裹古籍，保存完好。'],
  ['book_sutra','敦煌写经残卷','book','legendary', 26000 ,'墨迹古朴，纸质脆黄，极具文献价值。'],
  ['book_siku','四库全书抄本','book','epic', 14000 ,'楷法严谨，装帧考究。'],
  ['book_leather','西洋古籍','book','uncommon', 1500 ,'真皮封面，烫金书脊。'],
  ['tactical_helmet','战术头盔','tactical','uncommon', 1800 ,'复合材质，衬垫完整。'],
  ['tactical_vest','防弹战术背心','tactical','rare', 4200 ,'插板齐全，磨损轻微。'],
  ['tactical_nvg','夜视仪','tactical','epic', 11000 ,'三代增像管，成像清晰。'],
  ['tactical_binoculars','军用望远镜','tactical','uncommon', 2000 ,'高倍率，带测距功能。'],
  ['tactical_backpack','战术背包','tactical','common', 900 ,'MOLLE系统，容量可观。'],
  ['tactical_knife','战术直刀','tactical','common', 600 ,'刀刃锋利，刀柄防滑。'],
  ['tactical_gasmask','防毒面具','tactical','uncommon', 1600 ,'滤罐未开封，密封良好。'],
  ['tactical_radio','军用对讲机','tactical','common', 1100 ,'加密频段，通话清晰。'],
  ['tactical_rifle','狙击步枪','tactical','epic', 17000 ,'整枪带高倍镜，保养良好，来源不明。'],
  ['electronics_camera','复古胶片相机','electronics','uncommon', 2300 ,'成色尚佳，快门精准。'],
  ['electronics_drone','四轴无人机','electronics','rare', 5200 ,'带云台相机，飞行稳定。'],
  ['electronics_laptop','笔记本电脑','electronics','uncommon', 2600 ,'高配机型，屏幕无坏点。'],
  ['electronics_hdd','磁盘阵列','electronics','rare', 3800 ,'企业级硬盘，健康度良好。'],
  ['electronics_microscope','光学显微镜','electronics','uncommon', 1800 ,'物镜齐全，成像锐利。'],
  ['electronics_server','服务器机架','electronics','epic', 9500 ,'双路处理器，内存满配。'],
  ['luxury_watch','机械腕表','luxury','epic', 21000 ,'瑞士机芯，走时精准，表盘完好。'],
  ['luxury_bag','真皮名包','luxury','rare', 8000 ,'皮质柔软，五金无划痕。'],
  ['luxury_silk','丝绸面料','luxury','uncommon', 1700 ,'真丝质地，光泽柔和。'],
  ['luxury_wine','陈年名酒','luxury','rare', 4500 ,'酒标完整，液面正常。'],
  ['luxury_cigar','古董小提琴','luxury','common', 900 ,'琴身有旧漆，弦轴齐全，音色待调。'],
  ['luxury_pen','金笔','luxury','uncommon', 1900 ,'14K金尖，书写顺滑。'],
  ['industrial_generator','便携发电机','industrial','uncommon', 2700 ,'启动顺畅，噪音可控。'],
  ['industrial_tools','工具套装','industrial','common', 750 ,'工具齐全，略有使用痕迹。'],
  ['industrial_compressor','空气压缩机','industrial','uncommon', 2200 ,'压力稳定，气罐无锈蚀。'],
  ['industrial_welder','焊接设备','industrial','rare', 4300 ,'电流稳定，附件齐全。'],
  ['industrial_gauge','磁力演示仪','industrial','uncommon', 1400 ,'磁力线演示装置，教学实验用古董仪器。'],
  ['industrial_pump','工业水泵','industrial','common', 1100 ,'流量充足，外壳完好。'],
  ['junk_tire','旧马车','junk','common', 150 ,'木轮铁轴，车架朽坏，仅可拆料。'],
  ['junk_metal','报废车堆','junk','common', 300 ,'报废车辆堆积，铁件尚可回收。'],
  ['junk_furniture','旧家具','junk','common', 400 ,'木质松散，有修复价值。'],
  ['junk_books','旧书堆','junk','common', 200 ,'多为普及读物，品相差。'],
  ['junk_electronics','旧设备说明书','junk','common', 250 ,'旧设备说明书与图纸，纸页泛黄。'],
  ['special_antiquegun','古董刀剑','special','epic', 14000 ,'刀剑成套，刃身有暗纹，仪仗旧物。'],
  ['special_ivory','象牙雕件','special','epic', 16000 ,'牙纹细密，雕工精湛，属管制物品。'],
  ['special_mineral','稀有矿石标本','special','rare', 7000 ,'晶体完整，色泽罕见。'],
  ['special_goldbar','金条','special','epic', 24000 ,'纯度999.9，带编号证书。'],
  ['special_artifact','古希腊彩陶瓶','special','legendary', 35000 ,'黑绘陶瓶，器形完整，古希腊风格。'],
  // —— 扩充藏品 ——
  ['porcelain_yellow_vase','黄釉描金瓶','porcelain','rare', 8200 ,'黄釉匀净，描金细密。'],
  ['porcelain_celadon_plate','青釉刻花盘','porcelain','rare', 6800 ,'釉色如玉，刻花流畅。'],
  ['porcelain_teapot','紫砂胎执壶','porcelain','uncommon', 3200 ,'壶身包浆，出水顺畅。'],
  ['porcelain_bowl','青釉刻莲纹碗','porcelain','rare', 5600 ,'青釉温润，刻莲纹清晰，胎薄釉厚。'],
  ['porcelain_figurine','粉彩人物塑像','porcelain','epic', 17000 ,'神态生动，彩绘精细。'],
  ['painting_album','山水册页','painting','rare', 7200 ,'笔墨清雅，册页完整。'],
  ['painting_fan','成扇书画','painting','uncommon', 3800 ,'扇骨完好，墨色沉厚。'],
  ['painting_hanging','山居图立轴','painting','epic', 19500 ,'山峦叠翠，笔墨清雅，立轴装裱。'],
  ['painting_ink_bamboo','墨竹手卷','painting','epic', 16000 ,'墨分五色，竹节劲挺。'],
  ['painting_portrait','祖宗画像','painting','rare', 6400 ,'设色古雅，衣纹规整。'],
  ['painting_modern','当代抽象油画','painting','uncommon', 4200 ,'色彩大胆，笔触奔放。'],
  ['jade_disc','谷纹玉璧','jade','epic', 21000 ,'沁色自然，谷纹规整。'],
  ['jade_cicada','玉蝉','jade','rare', 7600 ,'汉八刀风格，玉质温润。'],
  ['jade_dragon','玉龙形佩','jade','legendary', 42000 ,'造型古朴，沁色斑斓。'],
  ['jade_cup','玉雕爵杯','jade','epic', 18400 ,'整料掏膛，纹饰精美。'],
  ['jade_ornament','玉组佩','jade','rare', 8800 ,'串联完整，玉色统一。'],
  ['jade_vase','痕都斯坦玉瓶','jade','legendary', 46000 ,'薄胎透光，纹饰繁复。'],
  ['bronze_mirror','汉代铜镜','bronze','rare', 9200 ,'镜面尚可，纹饰清晰。'],
  ['bronze_censer','冲天耳铜炉','bronze','epic', 15600 ,'皮壳老到，款识工整。'],
  ['bronze_coin','先秦圆钱','bronze','uncommon', 3600 ,'圆形方孔，锈色自然，铭文可辨。'],
  ['bronze_vessel','兽面纹尊','bronze','legendary', 56000 ,'器型雄浑，纹饰狞厉。'],
  ['bronze_statue','鎏金铜佛','bronze','legendary', 62000 ,'鎏金尚存，开脸慈祥。'],
  ['bronze_weapon','青铜钺','bronze','epic', 14500 ,'刃部完好，銎部有纹。'],
  ['jewelry_brooch','宝石胸针','jewelry','epic', 16800 ,'镶嵌完整，金工精细。'],
  ['jewelry_bracelet','金币一对','jewelry','rare', 10400 ,'金币两枚，金质纯正，纹饰清晰。'],
  ['jewelry_earrings','银累丝吊坠','jewelry','epic', 15200 ,'银累丝镶宝吊坠，工艺细密。'],
  ['jewelry_tiara','钻冕','jewelry','legendary', 58000 ,'钻光璀璨，冠架完整。'],
  ['jewelry_cameo','鎏金玉牌','jewelry','uncommon', 4600 ,'玉牌鎏金边框，嵌绿松石。'],
  ['jewelry_ring_gold','嵌宝金戒','jewelry','rare', 9600 ,'戒托厚实，宝石净透。'],
  ['book_manuscript','泥金写本残页','book','epic', 17500 ,'泥金描画，字迹清晰。'],
  ['book_scroll','青石雕执壶','special','rare', 5400 ,'青石圆雕执壶，器身有纹，年代待考。'],
  ['book_atlas','1885年英伦旧书','book','epic', 14800 ,'1885 年伦敦出版，皮面精装。'],
  ['book_bible','羊皮纸圣经','book','rare', 8400 ,'皮面完好，内页完整。'],
  ['book_ledger','商号流水账','book','uncommon', 2400 ,'毛笔小楷，记录清晰。'],
  ['book_print','木刻插图本','book','common', 900 ,'版画清晰，边角磨损。'],
  ['tactical_scope','高倍瞄准镜','tactical','epic', 12800 ,'镜片通透，分化清晰。'],
  ['tactical_ammo','弹药箱','tactical','common', 850 ,'木箱完整，未受潮。'],
  ['tactical_holster','战术枪套','tactical','uncommon', 1600 ,'扣具完好，磨损轻微。'],
  ['tactical_boots','作战靴','tactical','common', 700 ,'鞋底厚实，鞋面完好。'],
  ['tactical_uniform','迷彩作战服','tactical','uncommon', 1900 ,'尺码标准，无破损。'],
  ['tactical_flashlight','战术照明灯','tactical','common', 980 ,'灯珠正常，电池仓完好。'],
  ['tactical_compass','军用指南针','tactical','uncommon', 2100 ,'指针灵敏，刻度清晰。'],
  ['tactical_vest_plate','防弹插板','tactical','rare', 5400 ,'陶瓷完好，未击穿。'],
  ['electronics_radio','电子管收音机','electronics','uncommon', 3200 ,'通电有声，外壳完好。'],
  ['electronics_oscilloscope','示波器','electronics','rare', 5800 ,'波形稳定，探头齐全。'],
  ['electronics_projector','胶片放映机','electronics','rare', 6400 ,'运转正常，镜头通透。'],
  ['electronics_typewriter','机械打字机','electronics','uncommon', 2800 ,'字键灵活，带原箱。'],
  ['electronics_telephone','古董拨盘电话','electronics','common', 1200 ,'拨盘顺滑，铃声清脆。'],
  ['electronics_calculator','电子计算器','electronics','common', 600 ,'可开机，按键正常。'],
  ['electronics_gpu','图形显卡','electronics','rare', 7200 ,'成色新，无维修。'],
  ['electronics_camera_lens','专业镜头','electronics','epic', 11200 ,'镜片无霉，对焦顺滑。'],
  ['luxury_sunglasses','大牌墨镜','luxury','uncommon', 2400 ,'镜架完好，带盒。'],
  ['luxury_perfume','古董香水瓶','luxury','rare', 6200 ,'瓶身完整，余香犹存。'],
  ['luxury_scarf','真丝方巾','luxury','uncommon', 2200 ,'印花精美，无勾丝。'],
  ['luxury_shoes','手工皮鞋','luxury','rare', 5800 ,'皮质柔软，几乎未穿。'],
  ['luxury_lighter','古董打火机','luxury','uncommon', 2600 ,'打火顺畅，外壳光洁。'],
  ['luxury_chess','乌木木料','luxury','rare', 6800 ,'乌木原木料，纹理细密，可雕可用。'],
  ['industrial_motor','工业电机','industrial','uncommon', 3400 ,'运转平稳，线圈完好。'],
  ['industrial_valve','不锈钢阀件','industrial','common', 900 ,'无锈蚀，密封良好。'],
  ['industrial_drill','工业电钻','industrial','common', 1100 ,'转速正常，附件齐全。'],
  ['industrial_gauge_pressure','压力表组','industrial','uncommon', 1800 ,'读数准确，表盘清晰。'],
  ['industrial_chain','重型链条','industrial','common', 780 ,'无断链，需除锈。'],
  ['industrial_bearing','精密轴承','industrial','uncommon', 2200 ,'原封未启，精度高。'],
  ['junk_barrel','旧铁桶','junk','common', 220 ,'锈蚀严重，仅可回收。'],
  ['junk_crate','破木箱','junk','common', 180 ,'木板松散，可拆用。'],
  ['junk_tools','旧铁艺长椅','junk','common', 340 ,'铁艺长椅，锈迹斑斑，座面尚存。'],
  ['junk_bottles','旧玻璃瓶','junk','common', 160 ,'瓶身完整，多为普品。'],
  ['junk_paper','旧版英文小说','junk','common', 120 ,'旧版英文小说，书脊破损，纸页完整。'],
  ['junk_cloth','旧布料','junk','common', 150 ,'褪色磨损，可再利用。'],
  ['junk_parts','旧档案夹','junk','common', 420 ,'蓝色档案夹，内页散乱，编号 2。'],
  ['special_meteorite','陨石标本','special','epic', 26000 ,'熔壳完整，磁性明显。'],
  ['special_fossil','古生物化石','special','rare', 12500 ,'骨骼清晰，清理完好。'],
  ['special_shell','巨型贝壳','special','uncommon', 1900 ,'壳体完整，色泽自然。'],
  ['special_trophy','纯金奖杯','special','epic', 32000 ,'铭文清晰，重量可观。'],
  ['special_medal','古董勋章','special','rare', 8600 ,'珐琅完好，绶带尚存。'],
  ['special_mask','黄金面具','special','legendary', 72000 ,'锤揲成形，纹饰神秘。'],
  ['special_urn','彩陶罐组','special','epic', 16800 ,'彩绘陶罐四件一组，人物兽首装饰。'],
  ['special_relic','宗教圣物匣','special','legendary', 58000 ,'银质匣体，内衬完好。'],
];

// 占格数：品质越高占格越多（竞拍之王的"格位"机制）
const SLOTS = { common: 1, uncommon: 1, rare: 2, epic: 3, legendary: 4 };

const ITEM_MAP = Object.fromEntries(ITEMS.map(a => [a[0], {
  id: a[0], name: a[1], category: a[2], rarity: a[3], baseValue: a[4], desc: a[5],
  slots: SLOTS[a[3]],
  img: `assets/items/${a[0]}.jpg`,
}]));

// === 角色（玩家可选）===
const CHARACTERS = [
  {
    id: 'appraiser', name: '鉴定师', title: '眼力即财富', color: '#4a9fff',
    desc: '多年浸淫古玩市场，一眼断真伪。',
    skill: '行家估价', skillDesc: '随机抽两件货物做粗略估价，只给价值量级，不透露具体货品。',
    passive: '被动：估值误差 -20%',
  },
  {
    id: 'informant', name: '线人', title: '消息就是金钱', color: '#5ec27a',
    desc: '游走于灰色地带，对对手了如指掌。',
    skill: '行情预判', skillDesc: '揭示对手出价区间，进而锁定最强对手的心理上限。',
    passive: '被动：可见对手历史出价',
  },
  {
    id: 'veteran', name: '老兵', title: '直觉不会骗人', color: '#d9a441',
    desc: '从战场到拍卖场，嗅觉敏锐。',
    skill: '战场直觉', skillDesc: '逐次揭示来源、物品总数与箱内主品类。',
    passive: '被动：每场抽检 +1 次',
  },
  {
    id: 'engineer', name: '工程师', title: '用数据说话', color: '#b069ff',
    desc: '结构工程师，擅长扫描分析。',
    skill: '结构扫描', skillDesc: '3 次递进扫描稀有+、史诗+及普通/杂物件数。',
    passive: '被动：技能次数 +1',
  },
  {
    id: 'psychologist', name: '心理学家', title: '看穿你的伪装', color: '#ff6b9d',
    desc: '精通微表情与行为心理。',
    skill: '读心术', skillDesc: '标记诈唬对手，进而揭示对手的上头(tilt)状态。',
    passive: '被动：常驻显示对手信心',
  },
  {
    id: 'broker', name: '掮客', title: '没有我搞不到的消息', color: '#ff8a3d',
    desc: '人脉广阔，专做内幕生意。',
    skill: '内幕消息', skillDesc: '揭示是否含传说藏品，进而揭示史诗及以上藏品品类。',
    passive: '被动：买家费用 -20%',
  },
];

// === 拍卖场（地图）===
// capacity: 仓库总格数；items 为物品件数范围；entry 为不退的入场费；
// premium: 成交后买家佣金；feeRate: 交割/仓储/鉴定等成交杂费；rounds: 暗标最多轮数
const VENUES = [
  {
    id: 'port', name: '港口仓库', tag: '新手场', entry: 6000, premium: 0.15, feeRate: 0.05, rounds: 3,
    hot: 'electronics', hotBonus: 0.10, risk: 1,
    desc: '海关罚没物资，品类繁杂，价值普遍偏低。',
    capacity: 28, items: [16,24], weights: { common:55, uncommon:30, rare:12, epic:3, legendary:0 },
    cats: ['junk','tactical','electronics','industrial','porcelain'], mult: 1.0,
  },
  {
    id: 'dock', name: '货运码头', tag: '常规场', entry: 16000, premium: 0.16, feeRate: 0.06, rounds: 4,
    hot: 'luxury', hotBonus: 0.10, risk: 2,
    desc: '集装箱滞留拍卖，偶有精品混杂其中。',
    capacity: 38, items: [20,28], weights: { common:35, uncommon:35, rare:22, epic:7, legendary:1 },
    cats: ['porcelain','jade','tactical','electronics','luxury','junk'], mult: 1.2,
  },
  {
    id: 'bonded', name: '保税区', tag: '进阶场', entry: 35000, premium: 0.18, feeRate: 0.07, rounds: 4,
    hot: 'jewelry', hotBonus: 0.12, risk: 3,
    desc: '高价值罚没品集中地，竞争者更为老练。',
    capacity: 46, items: [22,30], weights: { common:15, uncommon:30, rare:35, epic:17, legendary:3 },
    cats: ['jade','jewelry','bronze','luxury','book','porcelain'], mult: 1.5,
  },
  {
    id: 'military', name: '军需仓库', tag: '专项场', entry: 27000, premium: 0.17, feeRate: 0.06, rounds: 4,
    hot: 'tactical', hotBonus: 0.15, risk: 3,
    desc: '退役军事物资专场，装备爱好者必争之地。',
    capacity: 42, items: [20,28], weights: { common:20, uncommon:35, rare:30, epic:13, legendary:2 },
    cats: ['tactical','industrial','electronics','special'], mult: 1.35,
  },
  {
    id: 'antique', name: '古董行', tag: '收藏场', entry: 55000, premium: 0.20, feeRate: 0.08, rounds: 5,
    hot: 'porcelain', hotBonus: 0.15, risk: 4,
    desc: '馆藏级珍品现身，真假难辨，一念天堂。',
    capacity: 46, items: [22,30], weights: { common:5, uncommon:20, rare:35, epic:30, legendary:10 },
    cats: ['porcelain','jade','bronze','book','painting','jewelry'], mult: 1.8,
  },
  {
    id: 'secret', name: '隐秘拍卖会', tag: '终极场', entry: 125000, premium: 0.22, feeRate: 0.10, rounds: 5,
    hot: 'special', hotBonus: 0.15, risk: 5,
    desc: '传闻中的暗网拍卖，大红频出，倾家荡产亦有可能。',
    capacity: 54, items: [24,34], weights: { common:0, uncommon:10, rare:25, epic:40, legendary:25 },
    cats: ['jade','bronze','jewelry','special','painting','luxury'], mult: 2.5,
  },
];

// === 对手 AI（14 位，分三档段位）===
// tier: rookie 新手 / veteran 老手 / elite 精英 / legend 传奇
const OPPONENTS = [
  // —— 新手档 ——
  { id: 'newbie', name: '小陈', style: 'rookie', tier: 'rookie', desc: '刚入行，出价全凭感觉', color: '#7f8b99' },
  { id: 'auntie', name: '王阿姨', style: 'rookie', tier: 'rookie', desc: '听说这行能赚钱就来了', color: '#9c8f7f' },
  // —— 老手档 ——
  { id: 'k', name: '老K', style: 'aggressive', tier: 'veteran', desc: '出手阔绰，喜欢碾压对手', color: '#ff6b5a' },
  { id: 'money', name: '钱多多', style: 'analytical', tier: 'veteran', desc: '精打细算，只赚有把握的钱', color: '#5aa9ff' },
  { id: 'mad', name: '疯狗', style: 'gambler', tier: 'veteran', desc: '捉摸不定，全凭直觉出价', color: '#a97bff' },
  { id: 'iron', name: '铁算盘', style: 'calculator', tier: 'veteran', desc: '冷静理性，分毫不差', color: '#d9a441' },
  // —— 精英档 ——
  { id: 'snake', name: '蛇皮', style: 'bluffer', tier: 'elite', desc: '虚张声势，擅长心理战', color: '#5ec27a' },
  { id: 'cold', name: '冷面', style: 'calculator', tier: 'elite', desc: '从不表露情绪的职业买家', color: '#8f9aa8' },
  { id: 'gambler2', name: '十三', style: 'gambler', tier: 'elite', desc: '赌桌上练出来的胆子', color: '#e0713d' },
  { id: 'appraiser2', name: '秦掌柜', style: 'analytical', tier: 'elite', desc: '古董行当出身，眼力极准', color: '#59c7c2' },
  // —— 传奇档 ——
  { id: 'shark', name: '白鲨', style: 'shark', tier: 'legend', desc: '拍卖场的顶级猎手，专吃散户', color: '#e8456b' },
  { id: 'phantom', name: '幽灵', style: 'bluffer', tier: 'legend', desc: '从未露过真容的神秘买家', color: '#b4c6ff' },
  { id: 'empress', name: '女王', style: 'aggressive', tier: 'legend', desc: '看中的东西从不放手', color: '#ffb03a' },
  { id: 'clock', name: '钟先生', style: 'calculator', tier: 'legend', desc: '把每一分钱都算到极致', color: '#a8b06a' },
];

// 各场次可出现的对手段位与人数
const VENUE_ROSTER = {
  port:     { tiers: ['rookie', 'veteran'], count: [3, 4] },
  dock:     { tiers: ['rookie', 'veteran'], count: [4, 5] },
  bonded:   { tiers: ['veteran', 'elite'],  count: [4, 5] },
  military: { tiers: ['veteran', 'elite'],  count: [4, 5] },
  antique:  { tiers: ['elite'],             count: [4, 5] },
  secret:   { tiers: ['elite', 'legend'],   count: [5, 5] },
};

const STYLE_LABELS = {
  aggressive: '激进型', bluffer: '诈唬型', analytical: '分析型', gambler: '赌徒型',
  calculator: '精算型', shark: '猎手型', rookie: '新手',
};

const TIER_LABELS = {
  rookie: '新手', veteran: '老手', elite: '精英', legend: '传奇',
};

// === 拍场事件（每场随机触发，改变博弈环境）===
const AUCTION_EVENTS = [
  { id: 'none', name: '风平浪静', desc: '今天没什么特别的。', w: 34 },
  { id: 'hot', name: '竞拍热潮', desc: '全场气氛火热，对手更愿意抢。', w: 16, good: 1, aggression: 0.25, bidLift: 0.10 },
  { id: 'cold', name: '门可罗雀', desc: '到的人不多，捡漏机会来了。', w: 16, aggression: -0.15, bidLift: -0.12 },
  { id: 'rumor', name: '小道消息', desc: '传闻这柜有硬货，人人都在打听。', w: 14, good: 1, extraClue: true, bidLift: 0.08 },
  { id: 'tycoon', name: '神秘大买家', desc: '有一位生面孔参与竞拍。', w: 12, extraRival: 1, bidLift: 0.12 },
  { id: 'inspection', name: '现场验货', desc: '允许开箱抽检，估值更准。', w: 12, good: 1, accuracy: 0.5 },
];

// === 来源提示（线索）===
const ORIGINS = [
  '沿海港口截获的弃货柜', '仓库清仓物资', '海关罚没拍卖品',
  '企业破产资产处置', '神秘货轮无人认领货物', '保险理赔回收品',
  '边境检查站查获物品', '拍卖行委托的匿名藏品',
];

const HINTS = [
  '透过缝隙可见器物光泽', '箱体沉重，疑似金属制品', '有明显木质包装痕迹',
  '闻到淡淡的樟脑气味', '外包装印有易碎标识', '箱内有液体晃动声',
  '可见丝绸织物边角', '外箱标注精密仪器', '包装上有古玩字样',
];

// === 品类观察线索：让线索关联箱内真实物品 ===
const CATEGORY_HINTS = {
  porcelain: ['透过缝隙可见青花瓷釉色', '隐约可见细密开片纹路', '包装印有易碎·瓷器标识'],
  painting:  ['可见卷轴轴头露出', '闻到淡淡的墨香与宣纸味', '外箱标注防潮字画'],
  jade:      ['缝隙透出温润玉石光泽', '箱内有玉石碰撞的脆响', '包装印有玉石收藏字样'],
  bronze:    ['箱体沉重，疑似金属铸件', '隐约可见青铜绿锈', '有古老金属特有的沉闷气味'],
  jewelry:   ['缝隙闪过宝石反光', '可见首饰绒布托盘边角', '外箱标注贵重物品'],
  book:      ['闻到旧纸与樟脑气味', '可见线装书页边角', '外箱标注古籍·防潮'],
  tactical:  ['可见织带与卡扣痕迹', '箱体印有军规编号', '有 nylon 织物摩擦声'],
  electronics:['外箱标注精密仪器', '可见电路板包装泡沫', '有电子元件防潮袋'],
  luxury:    ['可见皮质与金属五金', '缝隙透出丝绸光泽', '外包装印有名牌标识'],
  industrial:['箱体沉重，疑似机械部件', '有润滑油气味', '外箱标注工业设备'],
  junk:      ['箱内杂物碰撞声杂乱', '包装简陋破旧', '有明显锈蚀气味'],
  special:   ['外箱贴有红色管制标签', '可见异常包装与封条', '箱体重量与体积不符'],
};

// === 成就字典 ===
const ACHIEVEMENTS = {
  jackpot:      { name: '一击致命', desc: '单场盈利超过 ¥200,000' },
  legend:       { name: '传说入手', desc: '开出传说级藏品' },
  collector:    { name: '收藏家',   desc: '发现30种藏品' },
  veteranBidder:{ name: '老练买家', desc: '参与10场竞拍' },
  rich:         { name: '富豪',     desc: '资金突破 ¥800,000' },
};

// ============================================================
// 元进度系统：声望等级 / 信誉币 / 角色强化 / 每日任务
// ============================================================

// 声望等级：累计声望推进，每级奖励信誉币
const REP_LEVELS = [
  { lv: 1,  need: 0,    credit: 0 },
  { lv: 2,  need: 120,  credit: 6 },
  { lv: 3,  need: 320,  credit: 8 },
  { lv: 4,  need: 640,  credit: 10 },
  { lv: 5,  need: 1100, credit: 12 },
  { lv: 6,  need: 1800, credit: 15 },
  { lv: 7,  need: 2800, credit: 18 },
  { lv: 8,  need: 4200, credit: 22 },
  { lv: 9,  need: 6200, credit: 26 },
  { lv: 10, need: 9000, credit: 30 },
];

// 角色强化树：用信誉币购买，永久生效，跨局保留
const UPGRADES = {
  appraiser: [
    { id: 'ap_eye',  name: '锐利之眼', desc: '粗略估价区间收窄 30%',        cost: 8, max: 3 },
    { id: 'ap_grip', name: '第三把尺', desc: '粗略估价次数 +1',      cost: 18, max: 1 },
  ],
  informant: [
    { id: 'in_ear',  name: '顺风耳',   desc: '行情预判多公开 1 名对手出价区间', cost: 10, max: 3 },
    { id: 'in_net',  name: '人脉网',   desc: '额外显示对手剩余资金的精确值',   cost: 16, max: 1 },
  ],
  veteran: [
    { id: 'vt_deal', name: '老关系',   desc: '每场抽检 +1 次',                 cost: 12, max: 1 },
    { id: 'vt_ref',  name: '退伍证',   desc: '抽检区间收窄到 ±15%',            cost: 14, max: 1 },
  ],
  engineer: [
    { id: 'en_scan', name: '透视仪',   desc: '第 3 次扫描锁定最高品质档位',    cost: 12, max: 1 },
    { id: 'en_disc', name: '内部价',   desc: '买家费用降低 6%',               cost: 16, max: 1 },
  ],
  psychologist: [
    { id: 'ps_read', name: '微表情',   desc: '信心条旁显示对手出价倾向',      cost: 10, max: 1 },
    { id: 'ps_calm', name: '情绪稳定', desc: '每场抽检 +1 次',                 cost: 14, max: 1 },
  ],
  broker: [
    { id: 'br_fee',  name: '渠道费',   desc: '买家费用降低 8%',               cost: 12, max: 3 },
    { id: 'br_ins',  name: '行业消息', desc: '开箱前额外获得一条档位情报',    cost: 18, max: 1 },
  ],
};

// 每日任务池：每天随机抽 3 个
const DAILY_TASKS = [
  { id: 'auction3', name: '参与 3 场竞拍',        target: 3, rep: 40, credit: 3 },
  { id: 'win1',    name: '拍中 1 场',            target: 1, rep: 30, credit: 4 },
  { id: 'legend',  name: '开箱见到传说级藏品',    target: 1, rep: 60, credit: 6 },
  { id: 'profit',  name: '单场盈利超过 30 万',    target: 1, rep: 70, credit: 7 },
  { id: 'collect5',name: '新发现 5 种藏品',       target: 5, rep: 35, credit: 4 },
  { id: 'fold',    name: '主动止损放弃 2 场',     target: 2, rep: 25, credit: 3 },
  { id: 'rare3',   name: '开箱见到 3 件稀有以上',  target: 3, rep: 50, credit: 5 },
  { id: 'nobid',   name: '流拍 1 场（全场弃标）',  target: 1, rep: 20, credit: 3 },
];

// 连续签到奖励（streak 第 N 天）
const STREAK_REWARDS = [
  { d: 1, rep: 20,  credit: 2 },
  { d: 2, rep: 30,  credit: 3 },
  { d: 3, rep: 50,  credit: 5 },
  { d: 4, rep: 60,  credit: 6 },
  { d: 5, rep: 80,  credit: 8 },
  { d: 6, rep: 100, credit: 10 },
  { d: 7, rep: 150, credit: 15 },
];
