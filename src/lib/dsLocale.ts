/**
 * DaoSearch 榜单 / 频道中文兜底映射。
 *
 * 后端 zh 字段优先；这里按官网各平台榜单页的 rank_type / channel key 补常见译名，
 * 未命中一律回退后端原文，不硬猜、不编造，避免把榜单名翻错。
 * 译名依据 daosearch.io 各平台 /rankings 页的英文标签对照整理。
 */

const BOARD_CN: Record<string, string> = {
  /* ---- 起点中文网 ---- */
  yuepiao: '月票榜',
  mm_yuepiao: '女频月票榜',
  recom: '推荐榜',
  collect: '收藏榜',
  hotsales: '畅销榜',
  readindex: '阅读指数榜',
  vipcollect: 'VIP 收藏榜',
  vipup: '连载更新榜',
  pubnewbook: '公众作者新书',
  newauthor: '新人新书',
  newfans: '读者热议',

  /* ---- 番茄小说 ---- */
  reading: '在读榜',
  recommend: '推荐榜',
  peak: '巅峰榜',
  darkhorse: '黑马榜',
  newbook: '新书榜',
  following: '关注榜',
  friends: '读者热议',
  completed: '完结榜',
  gifts: '打赏榜',

  /* ---- 晋江文学城 ---- */
  monthly: '月度榜',
  quarterly: '季度榜',
  halfyear: '半年榜',
  totalscore: '总分榜',
  vipgold: 'VIP 金榜',
  kingticket: '霸王票榜',
  endgold: '完结金榜',
  changsheng: '殿堂榜',
  cultivate: '读者培育',
  resident: '驻站作者',
  wordcount: '字数榜',
  diligence: '勤奋榜',
  renewlist: '最新更新',
  deep: '深度培育',
  seedling_lab: '苗圃',
  taowen: '淘文',
  halfend: '中途千收',
  end_all_subscribed: '完结全订',
  end_yesterday_per_1000: '完结周千收',
  novice_gold: '新人金榜',
  vip_recommend: 'VIP 精选',

  /* ---- 飞卢小说网 ---- */
  monthly_clicks: '月点击榜',
  weekly_clicks: '周点击榜',
  total_clicks: '总点击榜',
  hot_24h: '24 小时热销',
  newbook_pk: '新书 PK',
  sales: '畅销榜',
  sales_day: '日销榜',
  sales_week: '周销榜',
  sales_month: '月销榜',
  sales_year: '年销榜',
  rating_week: '周评分榜',
  rating_month: '月评分榜',
  god_this_year: '年度最佳',
  god_2025: '2025 最佳',
  god_2024: '2024 最佳',
  god_2023: '2023 最佳',
  god_2022: '2022 最佳',
  god_2021: '2021 最佳',
  new_books: '新书',
  recently_updated: '最新更新',
  monthly_tickets: '月票榜',
  tickets_last_month: '上月月票',
  urge: '催更榜',
  reviews: '评论榜',
  weekly_flowers: '周鲜花',
  monthly_flowers: '月鲜花',
  total_flowers: '总鲜花',
  weekly_collect: '周收藏',
  monthly_collect: '月收藏',
  total_collect: '总收藏',
  weekly_reward: '周打赏',
  monthly_reward: '月打赏',
  total_reward: '总打赏',

  /* ---- 七猫免费小说 ---- */
  hot_list: '热度榜',
  hot_list_month: '月热度榜',
  must_read_list: '必读榜',
  rec_list: '推荐榜',
  up_list: '上升榜',
  new_list: '新书榜',
  new_list_month: '月新书榜',
  end_list: '新完结榜',
  end_list_all: '全完结榜',
  good_comment_list: '好评榜',
  hot_search_list: '热搜榜',
  hot_search_list_month: '月热搜榜',
  ticket_list: '投票榜',
  ticket_list_month: '月投票榜',
  reward_value_list: '打赏榜',
  reward_user_list: '粉丝榜',
  craft_list: '匠心榜',

  /* ---- 纵横中文网 ---- */
  bestselling: '畅销榜',
  recommends: '推荐榜',
  donations: '打赏榜',
  clicks: '点击榜',
  updates: '更新榜',

  /* ---- SF 轻小说 ---- */
  monthly_tickets_month: '月票榜',
  monthly_tickets_all: '总月票榜',
  clicks_month: '人气榜',
  bestselling_month: '畅销榜',
  collections_month: '收藏榜',
  likes_month: '点赞榜',
  new_collections_all: '新书榜',
  comments_month: '讨论榜',
  donations_all: '打赏榜',
  updates_month: '更新榜',

  /* ---- 刺猬猫 ---- */
  yp_month: '月票榜',
  yp_week: '周月票榜',
  yp_total: '总月票榜',
  fans_value_month: '畅销榜',
  no_vip_click_month: '点击榜',
  favor_month: '收藏榜',
  recommend_month: '推荐榜',
  yp_new_month: '新书月票',
  blade_month: '刀剑榜',
  track_read_month: '追读榜',
  word_count_month: '更新榜',
  tsukkomi_month: '吐槽榜',
  complet_month: '完结榜',

  /* ---- 17K 小说网 ---- */
  popular_week: '人气周榜',
  popular_month: '人气月榜',
  popular_total: '人气总榜',
  bestselling_week: '畅销周榜',
  rec_tickets_month: '推荐票榜',
  completed_week: '完结榜',
  free_new_week: '免费新书',
  donations_total: '打赏榜',
  comments_week: '讨论榜',
  updates_week: '更新榜',
  honor: '荣誉榜',

  /* ---- 书旗小说 ---- */
  golden: '金榜',
  male_hot_day: '今日热榜',
  male_hot_week: '本周热榜',
  male_recommend: '推荐榜',
  male_completed: '完结榜',
  male_top_rated: '好评榜',
  male_hot_search: '热搜榜',
  male_featured: '精选榜',
  female_golden: '女频金榜',

  /* ---- 长佩文学 ---- */
  '3_8': '人气榜',
  '1_1': '畅销榜',
  '26_1': '收益榜',
  '2_1': '付费新书',
  '27_8': '上升榜',
  '25_1': '热读榜',
  '10_1': '打赏榜',
  '7_1': '新书榜',
  '9_1': '新人榜',
  '18_1': '长篇榜',
  '5_83': '完结榜',
  '19_88': '短篇榜',
  quality_57: '年度精选',
  quality_53: '大赛获奖',
}

const CHANNEL_CN: Record<string, string> = {
  /* 通用 / 起点分类 */
  overall: '全部',
  male: '男频',
  female: '女频',
  chn21: '东方玄幻',
  chn1: '西方玄幻',
  chn2: '武侠',
  chn22: '仙侠',
  chn4: '都市',
  chn15: '现实题材',
  chn6: '军事',
  chn5: '历史',
  chn7: '游戏',
  chn8: '体育',
  chn9: '科幻',
  chn10: '悬疑灵异',
  chn12: '轻小说',
  chn20109: '无限流',

  /* 晋江频道 */
  yc: '原创',
  yq: '言情',
  noyq: '纯爱（耽美）',
  ys: '衍生',
  bh: '百合',
  nocp_plus: '无 CP',

  /* 长佩频道 */
  '75': '耽美（BL）',
  '74': '言情',
  '17': '百合（GL）',
  '73': '原创',
}

/** 榜单名：命中映射返回中文，否则用后端原文，最后才退回 key */
export function boardCn(key: string, fallback = ''): string {
  return fallback || BOARD_CN[key] || key
}

/** 频道 / 男女频名：命中映射返回中文，否则用后端原文，最后才退回 key */
export function channelCn(key: string, fallback = ''): string {
  return fallback || CHANNEL_CN[key] || key
}
