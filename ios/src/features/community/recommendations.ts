export type CommunityDay = {
  titleZh: string;
  titleEn: string;
  stopsZh: string[];
  stopsEn: string[];
};

export type CommunityTrip = {
  id: string;
  cityZh: string;
  cityEn: string;
  summaryZh: string;
  summaryEn: string;
  duration: number;
  author: string;
  likes: number;
  tagsZh: string[];
  tagsEn: string[];
  days: CommunityDay[];
};

export const COMMUNITY_TRIPS: CommunityTrip[] = [
  {
    id: 'chengdu-slow-4d', cityZh: '成都', cityEn: 'Chengdu', duration: 4,
    summaryZh: '熊猫、老街与川味小馆，节奏舒服的四日路线。',
    summaryEn: 'Pandas, historic lanes and Sichuan flavors at an easy pace.',
    author: 'Wander List 精选', likes: 328,
    tagsZh: ['美食', '人文', '轻松'], tagsEn: ['Food', 'Culture', 'Easy'],
    days: [
      { titleZh: '老成都初见', titleEn: 'Old Chengdu', stopsZh: ['人民公园', '宽窄巷子', '奎星楼街'], stopsEn: ["People's Park", 'Kuanzhai Alley', 'Kuixinglou Street'] },
      { titleZh: '熊猫与烟火气', titleEn: 'Pandas & local life', stopsZh: ['熊猫基地', '建设路', '九眼桥'], stopsEn: ['Panda Base', 'Jianshe Road', 'Jiuyan Bridge'] },
      { titleZh: '古迹与川味', titleEn: 'History & Sichuan flavor', stopsZh: ['武侯祠', '锦里', '玉林路'], stopsEn: ['Wuhou Shrine', 'Jinli Street', 'Yulin Road'] },
      { titleZh: '慢慢告别', titleEn: 'A slow farewell', stopsZh: ['东郊记忆', '太古里', '望平街'], stopsEn: ['Eastern Suburb Memory', 'Taikoo Li', 'Wangping Street'] },
    ],
  },
  {
    id: 'beijing-classic-4d', cityZh: '北京', cityEn: 'Beijing', duration: 4,
    summaryZh: '从中轴线到胡同，把经典地标和在地生活排在一起。',
    summaryEn: 'Iconic landmarks, hutongs and everyday Beijing in one route.',
    author: 'Mia · 北京', likes: 512,
    tagsZh: ['古建', '博物馆', '城市漫步'], tagsEn: ['Heritage', 'Museums', 'Walks'],
    days: [
      { titleZh: '中轴线', titleEn: 'Central Axis', stopsZh: ['天安门广场', '故宫', '景山公园'], stopsEn: ['Tiananmen Square', 'Forbidden City', 'Jingshan Park'] },
      { titleZh: '长城一日', titleEn: 'Great Wall day', stopsZh: ['慕田峪长城', '奥林匹克公园'], stopsEn: ['Mutianyu Great Wall', 'Olympic Park'] },
      { titleZh: '皇家园林', titleEn: 'Imperial gardens', stopsZh: ['颐和园', '圆明园', '五道口'], stopsEn: ['Summer Palace', 'Old Summer Palace', 'Wudaokou'] },
      { titleZh: '胡同生活', titleEn: 'Hutong life', stopsZh: ['雍和宫', '国子监', '什刹海'], stopsEn: ['Lama Temple', 'Guozijian', 'Shichahai'] },
    ],
  },
  {
    id: 'xian-history-3d', cityZh: '西安', cityEn: "Xi'an", duration: 3,
    summaryZh: '三天串起城墙、博物馆与长安夜色。',
    summaryEn: "Three days of city walls, museums and Chang'an nights.",
    author: 'Leo · 西安', likes: 276,
    tagsZh: ['历史', '夜景', '小吃'], tagsEn: ['History', 'Night views', 'Food'],
    days: [
      { titleZh: '城墙内外', titleEn: 'Inside the walls', stopsZh: ['西安城墙', '钟鼓楼', '回民街'], stopsEn: ["Xi'an City Wall", 'Bell & Drum Towers', 'Muslim Quarter'] },
      { titleZh: '大唐记忆', titleEn: 'Tang heritage', stopsZh: ['陕西历史博物馆', '大雁塔', '大唐不夜城'], stopsEn: ['Shaanxi History Museum', 'Giant Wild Goose Pagoda', 'Grand Tang Mall'] },
      { titleZh: '秦俑一日', titleEn: 'Terracotta Warriors', stopsZh: ['秦始皇兵马俑', '华清宫'], stopsEn: ['Terracotta Warriors', 'Huaqing Palace'] },
    ],
  },
  {
    id: 'hangzhou-lake-3d', cityZh: '杭州', cityEn: 'Hangzhou', duration: 3,
    summaryZh: '西湖骑行、寺院茶园和江南夜色。',
    summaryEn: 'West Lake rides, tea fields, temples and Jiangnan evenings.',
    author: 'Nina · 杭州', likes: 241,
    tagsZh: ['自然', '骑行', '茶文化'], tagsEn: ['Nature', 'Cycling', 'Tea'],
    days: [
      { titleZh: '西湖环游', titleEn: 'West Lake loop', stopsZh: ['断桥', '曲院风荷', '雷峰塔'], stopsEn: ['Broken Bridge', 'Quyuan Garden', 'Leifeng Pagoda'] },
      { titleZh: '茶与禅', titleEn: 'Tea & Zen', stopsZh: ['灵隐寺', '法喜寺', '龙井村'], stopsEn: ['Lingyin Temple', 'Faxi Temple', 'Longjing Village'] },
      { titleZh: '运河慢行', titleEn: 'Grand Canal stroll', stopsZh: ['小河直街', '桥西历史街区', '湖滨夜景'], stopsEn: ['Xiaohe Street', 'Qiaoxi Historic District', 'Hubin at night'] },
    ],
  },
  {
    id: 'shanghai-city-3d', cityZh: '上海', cityEn: 'Shanghai', duration: 3,
    summaryZh: '从外滩建筑到街区漫步，感受上海的城市节奏。',
    summaryEn: 'Waterfront architecture, historic neighborhoods and Shanghai city life.',
    author: 'Wander List 精选', likes: 0,
    tagsZh: ['城市漫步', '建筑', '美食'], tagsEn: ['City walks', 'Architecture', 'Food'],
    days: [
      { titleZh: '外滩与老城', titleEn: 'The Bund & old town', stopsZh: ['外滩', '豫园', '城隍庙'], stopsEn: ['The Bund', 'Yu Garden', 'City God Temple'] },
      { titleZh: '街区漫步', titleEn: 'Neighborhood walks', stopsZh: ['武康路', '安福路', '静安寺'], stopsEn: ['Wukang Road', 'Anfu Road', "Jing'an Temple"] },
      { titleZh: '城市天际线', titleEn: 'City skyline', stopsZh: ['上海博物馆', '陆家嘴', '滨江大道'], stopsEn: ['Shanghai Museum', 'Lujiazui', 'Riverside Promenade'] },
    ],
  },
  {
    id: 'xiamen-coast-3d', cityZh: '厦门', cityEn: 'Xiamen', duration: 3,
    summaryZh: '海边散步、老街与岛屿风景，慢慢体验鹭岛。',
    summaryEn: 'Coastal walks, old streets and island views at a relaxed pace.',
    author: 'Wander List 精选', likes: 0,
    tagsZh: ['海边', '自然', '轻松'], tagsEn: ['Coast', 'Nature', 'Easy'],
    days: [
      { titleZh: '海边与老城', titleEn: 'Coast & old town', stopsZh: ['中山路', '沙坡尾', '演武大桥观景台'], stopsEn: ['Zhongshan Road', 'Shapowei', 'Yanwu Bridge Viewpoint'] },
      { titleZh: '鼓浪屿', titleEn: 'Gulangyu Island', stopsZh: ['鼓浪屿', '菽庄花园', '日光岩'], stopsEn: ['Gulangyu Island', 'Shuzhuang Garden', 'Sunlight Rock'] },
      { titleZh: '环岛慢行', titleEn: 'Along the coast', stopsZh: ['厦门植物园', '曾厝垵', '环岛路'], stopsEn: ['Xiamen Botanical Garden', 'Zengcuoan', 'Huandao Road'] },
    ],
  },
];

export function communityTripById(id?: string): CommunityTrip | undefined {
  return COMMUNITY_TRIPS.find((trip) => trip.id === id);
}
