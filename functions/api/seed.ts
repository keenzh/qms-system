// Seed initial data - Cloudflare Pages Function
// Seeds default company, GB 55032-2022 sub-project categories, org structure & personnel
import type { Env } from './_utils';
import { corsHeaders, jsonResponse, errorResponse, supabaseUrl, supabaseHeaders } from './_utils';

// Organization & staff seed data (imported from companion JSON)
// Will be loaded at runtime from seed-org-data.json

/**
 * GB 55032-2022《建筑与市政工程施工质量控制通用规范》
 * 参考GB 50300-2013《建筑工程施工质量验收统一标准》
 * 分部分项工程分类种子数据
 */
const SEED_CATEGORIES = [
  // ==========================================
  // 一、地基与基础工程
  // ==========================================
  { code: '01', name: '地基与基础工程', level: 1, parentCode: '', sortOrder: 1 },
  { code: '0101', name: '土方工程', level: 2, parentCode: '01', sortOrder: 1 },
  { code: '010101', name: '土方开挖', level: 3, parentCode: '0101', sortOrder: 1 },
  { code: '010102', name: '土方回填', level: 3, parentCode: '0101', sortOrder: 2 },
  { code: '0102', name: '基坑支护工程', level: 2, parentCode: '01', sortOrder: 2 },
  { code: '010201', name: '排桩支护', level: 3, parentCode: '0102', sortOrder: 1 },
  { code: '010202', name: '地下连续墙', level: 3, parentCode: '0102', sortOrder: 2 },
  { code: '010203', name: '锚杆及土钉墙支护', level: 3, parentCode: '0102', sortOrder: 3 },
  { code: '010204', name: '水泥土桩墙支护', level: 3, parentCode: '0102', sortOrder: 4 },
  { code: '010205', name: '降水与排水', level: 3, parentCode: '0102', sortOrder: 5 },
  { code: '0103', name: '地基处理', level: 2, parentCode: '01', sortOrder: 3 },
  { code: '010301', name: '换填地基', level: 3, parentCode: '0103', sortOrder: 1 },
  { code: '010302', name: '夯实地基', level: 3, parentCode: '0103', sortOrder: 2 },
  { code: '010303', name: '复合地基', level: 3, parentCode: '0103', sortOrder: 3 },
  { code: '010304', name: '注浆加固地基', level: 3, parentCode: '0103', sortOrder: 4 },
  { code: '010305', name: '预压地基', level: 3, parentCode: '0103', sortOrder: 5 },
  { code: '010306', name: '振冲地基', level: 3, parentCode: '0103', sortOrder: 6 },
  { code: '0104', name: '桩基工程', level: 2, parentCode: '01', sortOrder: 4 },
  { code: '010401', name: '混凝土预制桩', level: 3, parentCode: '0104', sortOrder: 1 },
  { code: '010402', name: '预应力管桩', level: 3, parentCode: '0104', sortOrder: 2 },
  { code: '010403', name: '钢桩', level: 3, parentCode: '0104', sortOrder: 3 },
  { code: '010404', name: '灌注桩', level: 3, parentCode: '0104', sortOrder: 4 },
  { code: '0105', name: '地下防水工程', level: 2, parentCode: '01', sortOrder: 5 },
  { code: '010501', name: '防水混凝土', level: 3, parentCode: '0105', sortOrder: 1 },
  { code: '010502', name: '水泥砂浆防水层', level: 3, parentCode: '0105', sortOrder: 2 },
  { code: '010503', name: '卷材防水层', level: 3, parentCode: '0105', sortOrder: 3 },
  { code: '010504', name: '涂料防水层', level: 3, parentCode: '0105', sortOrder: 4 },
  { code: '010505', name: '塑料防水板防水层', level: 3, parentCode: '0105', sortOrder: 5 },
  { code: '010506', name: '金属板防水层', level: 3, parentCode: '0105', sortOrder: 6 },
  { code: '010507', name: '膨润土防水材料防水层', level: 3, parentCode: '0105', sortOrder: 7 },
  { code: '010508', name: '细部构造防水', level: 3, parentCode: '0105', sortOrder: 8 },
  { code: '010509', name: '注浆防水', level: 3, parentCode: '0105', sortOrder: 9 },
  { code: '0106', name: '混凝土基础', level: 2, parentCode: '01', sortOrder: 6 },
  { code: '010601', name: '模板', level: 3, parentCode: '0106', sortOrder: 1 },
  { code: '010602', name: '钢筋', level: 3, parentCode: '0106', sortOrder: 2 },
  { code: '010603', name: '混凝土', level: 3, parentCode: '0106', sortOrder: 3 },
  { code: '010604', name: '后浇带混凝土', level: 3, parentCode: '0106', sortOrder: 4 },
  { code: '010605', name: '混凝土结构缝处理', level: 3, parentCode: '0106', sortOrder: 5 },
  { code: '0107', name: '砌体基础', level: 2, parentCode: '01', sortOrder: 7 },
  { code: '010701', name: '砖砌体', level: 3, parentCode: '0107', sortOrder: 1 },
  { code: '010702', name: '混凝土砌块砌体', level: 3, parentCode: '0107', sortOrder: 2 },
  { code: '010703', name: '配筋砌体', level: 3, parentCode: '0107', sortOrder: 3 },
  { code: '010704', name: '石砌体', level: 3, parentCode: '0107', sortOrder: 4 },
  { code: '0108', name: '劲钢（管）混凝土基础', level: 2, parentCode: '01', sortOrder: 8 },
  { code: '0109', name: '钢结构基础', level: 2, parentCode: '01', sortOrder: 9 },
  { code: '010901', name: '钢结构焊接', level: 3, parentCode: '0109', sortOrder: 1 },
  { code: '010902', name: '紧固件连接', level: 3, parentCode: '0109', sortOrder: 2 },
  { code: '010903', name: '钢结构安装', level: 3, parentCode: '0109', sortOrder: 3 },

  // ==========================================
  // 二、主体结构工程
  // ==========================================
  { code: '02', name: '主体结构工程', level: 1, parentCode: '', sortOrder: 2 },
  { code: '0201', name: '混凝土结构', level: 2, parentCode: '02', sortOrder: 1 },
  { code: '020101', name: '模板', level: 3, parentCode: '0201', sortOrder: 1 },
  { code: '020102', name: '钢筋', level: 3, parentCode: '0201', sortOrder: 2 },
  { code: '020103', name: '混凝土', level: 3, parentCode: '0201', sortOrder: 3 },
  { code: '020104', name: '预应力', level: 3, parentCode: '0201', sortOrder: 4 },
  { code: '020105', name: '现浇结构', level: 3, parentCode: '0201', sortOrder: 5 },
  { code: '020106', name: '装配式结构', level: 3, parentCode: '0201', sortOrder: 6 },
  { code: '0202', name: '劲钢（管）混凝土结构', level: 2, parentCode: '02', sortOrder: 2 },
  { code: '0203', name: '砌体结构', level: 2, parentCode: '02', sortOrder: 3 },
  { code: '020301', name: '砖砌体', level: 3, parentCode: '0203', sortOrder: 1 },
  { code: '020302', name: '混凝土小型空心砌块砌体', level: 3, parentCode: '0203', sortOrder: 2 },
  { code: '020303', name: '石砌体', level: 3, parentCode: '0203', sortOrder: 3 },
  { code: '020304', name: '配筋砌体', level: 3, parentCode: '0203', sortOrder: 4 },
  { code: '020305', name: '填充墙砌体', level: 3, parentCode: '0203', sortOrder: 5 },
  { code: '0204', name: '钢结构', level: 2, parentCode: '02', sortOrder: 4 },
  { code: '020401', name: '钢结构焊接', level: 3, parentCode: '0204', sortOrder: 1 },
  { code: '020402', name: '紧固件连接', level: 3, parentCode: '0204', sortOrder: 2 },
  { code: '020403', name: '钢零部件加工', level: 3, parentCode: '0204', sortOrder: 3 },
  { code: '020404', name: '单层钢结构安装', level: 3, parentCode: '0204', sortOrder: 4 },
  { code: '020405', name: '多层及高层钢结构安装', level: 3, parentCode: '0204', sortOrder: 5 },
  { code: '020406', name: '网架结构安装', level: 3, parentCode: '0204', sortOrder: 6 },
  { code: '020407', name: '压型金属板', level: 3, parentCode: '0204', sortOrder: 7 },
  { code: '020408', name: '防腐涂料涂装', level: 3, parentCode: '0204', sortOrder: 8 },
  { code: '020409', name: '防火涂料涂装', level: 3, parentCode: '0204', sortOrder: 9 },
  { code: '0205', name: '木结构', level: 2, parentCode: '02', sortOrder: 5 },
  { code: '020501', name: '方木和原木结构', level: 3, parentCode: '0205', sortOrder: 1 },
  { code: '020502', name: '胶合木结构', level: 3, parentCode: '0205', sortOrder: 2 },
  { code: '020503', name: '轻型木结构', level: 3, parentCode: '0205', sortOrder: 3 },
  { code: '0206', name: '网架和索膜结构', level: 2, parentCode: '02', sortOrder: 6 },
  { code: '020601', name: '网架制作', level: 3, parentCode: '0206', sortOrder: 1 },
  { code: '020602', name: '网架安装', level: 3, parentCode: '0206', sortOrder: 2 },
  { code: '020603', name: '索膜安装', level: 3, parentCode: '0206', sortOrder: 3 },
  { code: '0207', name: '铝合金结构', level: 2, parentCode: '02', sortOrder: 7 },
  { code: '020701', name: '铝合金焊接', level: 3, parentCode: '0207', sortOrder: 1 },
  { code: '020702', name: '铝合金零部件加工', level: 3, parentCode: '0207', sortOrder: 2 },
  { code: '020703', name: '铝合金结构安装', level: 3, parentCode: '0207', sortOrder: 3 },

  // ==========================================
  // 三、建筑装饰装修工程
  // ==========================================
  { code: '03', name: '建筑装饰装修工程', level: 1, parentCode: '', sortOrder: 3 },
  { code: '0301', name: '地面工程', level: 2, parentCode: '03', sortOrder: 1 },
  { code: '030101', name: '基层铺设', level: 3, parentCode: '0301', sortOrder: 1 },
  { code: '030102', name: '整体面层铺设', level: 3, parentCode: '0301', sortOrder: 2 },
  { code: '030103', name: '板块面层铺设', level: 3, parentCode: '0301', sortOrder: 3 },
  { code: '030104', name: '木竹面层铺设', level: 3, parentCode: '0301', sortOrder: 4 },
  { code: '0302', name: '抹灰工程', level: 2, parentCode: '03', sortOrder: 2 },
  { code: '030201', name: '一般抹灰', level: 3, parentCode: '0302', sortOrder: 1 },
  { code: '030202', name: '装饰抹灰', level: 3, parentCode: '0302', sortOrder: 2 },
  { code: '030203', name: '清水砌体勾缝', level: 3, parentCode: '0302', sortOrder: 3 },
  { code: '030204', name: '保温层抹灰', level: 3, parentCode: '0302', sortOrder: 4 },
  { code: '0303', name: '门窗工程', level: 2, parentCode: '03', sortOrder: 3 },
  { code: '030301', name: '木门窗安装', level: 3, parentCode: '0303', sortOrder: 1 },
  { code: '030302', name: '金属门窗安装', level: 3, parentCode: '0303', sortOrder: 2 },
  { code: '030303', name: '塑料门窗安装', level: 3, parentCode: '0303', sortOrder: 3 },
  { code: '030304', name: '特种门安装', level: 3, parentCode: '0303', sortOrder: 4 },
  { code: '030305', name: '门窗玻璃安装', level: 3, parentCode: '0303', sortOrder: 5 },
  { code: '0304', name: '吊顶工程', level: 2, parentCode: '03', sortOrder: 4 },
  { code: '030401', name: '暗龙骨吊顶', level: 3, parentCode: '0304', sortOrder: 1 },
  { code: '030402', name: '明龙骨吊顶', level: 3, parentCode: '0304', sortOrder: 2 },
  { code: '0305', name: '轻质隔墙工程', level: 2, parentCode: '03', sortOrder: 5 },
  { code: '030501', name: '板材隔墙', level: 3, parentCode: '0305', sortOrder: 1 },
  { code: '030502', name: '骨架隔墙', level: 3, parentCode: '0305', sortOrder: 2 },
  { code: '030503', name: '活动隔墙', level: 3, parentCode: '0305', sortOrder: 3 },
  { code: '030504', name: '玻璃隔墙', level: 3, parentCode: '0305', sortOrder: 4 },
  { code: '0306', name: '饰面板工程', level: 2, parentCode: '03', sortOrder: 6 },
  { code: '030601', name: '饰面板安装', level: 3, parentCode: '0306', sortOrder: 1 },
  { code: '030602', name: '饰面砖粘贴', level: 3, parentCode: '0306', sortOrder: 2 },
  { code: '0307', name: '幕墙工程', level: 2, parentCode: '03', sortOrder: 7 },
  { code: '030701', name: '玻璃幕墙', level: 3, parentCode: '0307', sortOrder: 1 },
  { code: '030702', name: '金属幕墙', level: 3, parentCode: '0307', sortOrder: 2 },
  { code: '030703', name: '石材幕墙', level: 3, parentCode: '0307', sortOrder: 3 },
  { code: '030704', name: '陶板幕墙', level: 3, parentCode: '0307', sortOrder: 4 },
  { code: '0308', name: '涂饰工程', level: 2, parentCode: '03', sortOrder: 8 },
  { code: '030801', name: '水性涂料涂饰', level: 3, parentCode: '0308', sortOrder: 1 },
  { code: '030802', name: '溶剂型涂料涂饰', level: 3, parentCode: '0308', sortOrder: 2 },
  { code: '030803', name: '美术涂饰', level: 3, parentCode: '0308', sortOrder: 3 },
  { code: '0309', name: '裱糊与软包工程', level: 2, parentCode: '03', sortOrder: 9 },
  { code: '030901', name: '裱糊', level: 3, parentCode: '0309', sortOrder: 1 },
  { code: '030902', name: '软包', level: 3, parentCode: '0309', sortOrder: 2 },
  { code: '0310', name: '细部工程', level: 2, parentCode: '03', sortOrder: 10 },
  { code: '031001', name: '橱柜制作与安装', level: 3, parentCode: '0310', sortOrder: 1 },
  { code: '031002', name: '窗帘盒/窗台板/散热器罩制作与安装', level: 3, parentCode: '0310', sortOrder: 2 },
  { code: '031003', name: '门窗套制作与安装', level: 3, parentCode: '0310', sortOrder: 3 },
  { code: '031004', name: '护栏/扶手制作与安装', level: 3, parentCode: '0310', sortOrder: 4 },
  { code: '031005', name: '花饰制作与安装', level: 3, parentCode: '0310', sortOrder: 5 },

  // ==========================================
  // 四、建筑屋面工程
  // ==========================================
  { code: '04', name: '建筑屋面工程', level: 1, parentCode: '', sortOrder: 4 },
  { code: '0401', name: '基层与保护工程', level: 2, parentCode: '04', sortOrder: 1 },
  { code: '040101', name: '找坡层', level: 3, parentCode: '0401', sortOrder: 1 },
  { code: '040102', name: '找平层', level: 3, parentCode: '0401', sortOrder: 2 },
  { code: '040103', name: '隔汽层', level: 3, parentCode: '0401', sortOrder: 3 },
  { code: '040104', name: '隔离层', level: 3, parentCode: '0401', sortOrder: 4 },
  { code: '040105', name: '保护层', level: 3, parentCode: '0401', sortOrder: 5 },
  { code: '0402', name: '保温与隔热工程', level: 2, parentCode: '04', sortOrder: 2 },
  { code: '040201', name: '板状材料保温层', level: 3, parentCode: '0402', sortOrder: 1 },
  { code: '040202', name: '纤维材料保温层', level: 3, parentCode: '0402', sortOrder: 2 },
  { code: '040203', name: '喷涂硬泡聚氨酯保温层', level: 3, parentCode: '0402', sortOrder: 3 },
  { code: '040204', name: '现浇泡沫混凝土保温层', level: 3, parentCode: '0402', sortOrder: 4 },
  { code: '040205', name: '种植隔热层', level: 3, parentCode: '0402', sortOrder: 5 },
  { code: '040206', name: '架空隔热层', level: 3, parentCode: '0402', sortOrder: 6 },
  { code: '040207', name: '蓄水隔热层', level: 3, parentCode: '0402', sortOrder: 7 },
  { code: '0403', name: '防水与密封工程', level: 2, parentCode: '04', sortOrder: 3 },
  { code: '040301', name: '卷材防水层', level: 3, parentCode: '0403', sortOrder: 1 },
  { code: '040302', name: '涂膜防水层', level: 3, parentCode: '0403', sortOrder: 2 },
  { code: '040303', name: '复合防水层', level: 3, parentCode: '0403', sortOrder: 3 },
  { code: '040304', name: '接缝密封防水', level: 3, parentCode: '0403', sortOrder: 4 },
  { code: '0404', name: '瓦面与板面工程', level: 2, parentCode: '04', sortOrder: 4 },
  { code: '040401', name: '烧结瓦和混凝土瓦铺装', level: 3, parentCode: '0404', sortOrder: 1 },
  { code: '040402', name: '沥青瓦铺装', level: 3, parentCode: '0404', sortOrder: 2 },
  { code: '040403', name: '金属板铺装', level: 3, parentCode: '0404', sortOrder: 3 },
  { code: '040404', name: '玻璃采光顶铺装', level: 3, parentCode: '0404', sortOrder: 4 },
  { code: '0405', name: '细部构造工程', level: 2, parentCode: '04', sortOrder: 5 },
  { code: '040501', name: '檐口', level: 3, parentCode: '0405', sortOrder: 1 },
  { code: '040502', name: '檐沟和天沟', level: 3, parentCode: '0405', sortOrder: 2 },
  { code: '040503', name: '女儿墙和山墙', level: 3, parentCode: '0405', sortOrder: 3 },
  { code: '040504', name: '水落口', level: 3, parentCode: '0405', sortOrder: 4 },
  { code: '040505', name: '变形缝', level: 3, parentCode: '0405', sortOrder: 5 },
  { code: '040506', name: '伸出屋面管道', level: 3, parentCode: '0405', sortOrder: 6 },
  { code: '040507', name: '屋面出入口', level: 3, parentCode: '0405', sortOrder: 7 },
  { code: '040508', name: '反梁过水孔', level: 3, parentCode: '0405', sortOrder: 8 },
  { code: '040509', name: '设施基座', level: 3, parentCode: '0405', sortOrder: 9 },
  { code: '040510', name: '屋脊', level: 3, parentCode: '0405', sortOrder: 10 },
  { code: '040511', name: '屋顶窗', level: 3, parentCode: '0405', sortOrder: 11 },

  // ==========================================
  // 五、建筑给水排水及供暖工程
  // ==========================================
  { code: '05', name: '建筑给水排水及供暖工程', level: 1, parentCode: '', sortOrder: 5 },
  { code: '0501', name: '室内给水系统', level: 2, parentCode: '05', sortOrder: 1 },
  { code: '050101', name: '给水管道及配件安装', level: 3, parentCode: '0501', sortOrder: 1 },
  { code: '050102', name: '室内消火栓系统安装', level: 3, parentCode: '0501', sortOrder: 2 },
  { code: '050103', name: '给水设备安装', level: 3, parentCode: '0501', sortOrder: 3 },
  { code: '050104', name: '管道防腐', level: 3, parentCode: '0501', sortOrder: 4 },
  { code: '050105', name: '管道保温', level: 3, parentCode: '0501', sortOrder: 5 },
  { code: '0502', name: '室内排水系统', level: 2, parentCode: '05', sortOrder: 2 },
  { code: '050201', name: '排水管道及配件安装', level: 3, parentCode: '0502', sortOrder: 1 },
  { code: '050202', name: '雨水管道及配件安装', level: 3, parentCode: '0502', sortOrder: 2 },
  { code: '0503', name: '室内热水供应系统', level: 2, parentCode: '05', sortOrder: 3 },
  { code: '0504', name: '卫生器具安装', level: 2, parentCode: '05', sortOrder: 4 },
  { code: '0505', name: '室内供暖系统', level: 2, parentCode: '05', sortOrder: 5 },
  { code: '0506', name: '室外给水管网', level: 2, parentCode: '05', sortOrder: 6 },
  { code: '0507', name: '室外排水管网', level: 2, parentCode: '05', sortOrder: 7 },
  { code: '0508', name: '室外供热管网', level: 2, parentCode: '05', sortOrder: 8 },
  { code: '0509', name: '建筑中水系统及雨水利用系统', level: 2, parentCode: '05', sortOrder: 9 },
  { code: '0510', name: '游泳池及公共浴池水系统', level: 2, parentCode: '05', sortOrder: 10 },
  { code: '0511', name: '水景喷泉系统', level: 2, parentCode: '05', sortOrder: 11 },
  { code: '0512', name: '供热锅炉及辅助设备安装', level: 2, parentCode: '05', sortOrder: 12 },

  // ==========================================
  // 六、通风与空调工程
  // ==========================================
  { code: '06', name: '通风与空调工程', level: 1, parentCode: '', sortOrder: 6 },
  { code: '0601', name: '送排风系统', level: 2, parentCode: '06', sortOrder: 1 },
  { code: '060101', name: '风管与配件制作', level: 3, parentCode: '0601', sortOrder: 1 },
  { code: '060102', name: '部件制作', level: 3, parentCode: '0601', sortOrder: 2 },
  { code: '060103', name: '风管系统安装', level: 3, parentCode: '0601', sortOrder: 3 },
  { code: '060104', name: '风机与空气处理设备安装', level: 3, parentCode: '0601', sortOrder: 4 },
  { code: '0602', name: '防排烟系统', level: 2, parentCode: '06', sortOrder: 2 },
  { code: '0603', name: '除尘系统', level: 2, parentCode: '06', sortOrder: 3 },
  { code: '0604', name: '空调风系统', level: 2, parentCode: '06', sortOrder: 4 },
  { code: '0605', name: '净化空调系统', level: 2, parentCode: '06', sortOrder: 5 },
  { code: '0606', name: '制冷设备系统', level: 2, parentCode: '06', sortOrder: 6 },
  { code: '0607', name: '空调水系统', level: 2, parentCode: '06', sortOrder: 7 },
  { code: '0608', name: '防腐与绝热', level: 2, parentCode: '06', sortOrder: 8 },

  // ==========================================
  // 七、建筑电气工程
  // ==========================================
  { code: '07', name: '建筑电气工程', level: 1, parentCode: '', sortOrder: 7 },
  { code: '0701', name: '室外电气', level: 2, parentCode: '07', sortOrder: 1 },
  { code: '0702', name: '变配电室', level: 2, parentCode: '07', sortOrder: 2 },
  { code: '0703', name: '供电干线', level: 2, parentCode: '07', sortOrder: 3 },
  { code: '0704', name: '电气动力', level: 2, parentCode: '07', sortOrder: 4 },
  { code: '0705', name: '电气照明安装', level: 2, parentCode: '07', sortOrder: 5 },
  { code: '0706', name: '备用和不间断电源安装', level: 2, parentCode: '07', sortOrder: 6 },
  { code: '0707', name: '防雷及接地安装', level: 2, parentCode: '07', sortOrder: 7 },

  // ==========================================
  // 八、智能建筑工程
  // ==========================================
  { code: '08', name: '智能建筑工程', level: 1, parentCode: '', sortOrder: 8 },
  { code: '0801', name: '智能化集成系统', level: 2, parentCode: '08', sortOrder: 1 },
  { code: '0802', name: '信息接入系统', level: 2, parentCode: '08', sortOrder: 2 },
  { code: '0803', name: '用户电话交换系统', level: 2, parentCode: '08', sortOrder: 3 },
  { code: '0804', name: '信息网络系统', level: 2, parentCode: '08', sortOrder: 4 },
  { code: '0805', name: '综合布线系统', level: 2, parentCode: '08', sortOrder: 5 },
  { code: '0806', name: '移动通信室内信号覆盖系统', level: 2, parentCode: '08', sortOrder: 6 },
  { code: '0807', name: '卫星通信系统', level: 2, parentCode: '08', sortOrder: 7 },
  { code: '0808', name: '有线电视及卫星电视接收系统', level: 2, parentCode: '08', sortOrder: 8 },
  { code: '0809', name: '公共广播系统', level: 2, parentCode: '08', sortOrder: 9 },
  { code: '0810', name: '会议系统', level: 2, parentCode: '08', sortOrder: 10 },
  { code: '0811', name: '信息导引及发布系统', level: 2, parentCode: '08', sortOrder: 11 },
  { code: '0812', name: '时钟系统', level: 2, parentCode: '08', sortOrder: 12 },
  { code: '0813', name: '信息化应用系统', level: 2, parentCode: '08', sortOrder: 13 },
  { code: '0814', name: '建筑设备监控系统', level: 2, parentCode: '08', sortOrder: 14 },
  { code: '0815', name: '火灾自动报警系统', level: 2, parentCode: '08', sortOrder: 15 },
  { code: '0816', name: '安全防范系统', level: 2, parentCode: '08', sortOrder: 16 },
  { code: '0817', name: '智能化机房', level: 2, parentCode: '08', sortOrder: 17 },
  { code: '0818', name: '防雷与接地', level: 2, parentCode: '08', sortOrder: 18 },

  // ==========================================
  // 九、建筑节能工程（GB 55032-2022重点新增内容）
  // ==========================================
  { code: '09', name: '建筑节能工程', level: 1, parentCode: '', sortOrder: 9 },
  { code: '0901', name: '墙体节能工程', level: 2, parentCode: '09', sortOrder: 1 },
  { code: '090101', name: '外墙保温系统', level: 3, parentCode: '0901', sortOrder: 1 },
  { code: '090102', name: '外墙隔热系统', level: 3, parentCode: '0901', sortOrder: 2 },
  { code: '090103', name: '自保温墙体', level: 3, parentCode: '0901', sortOrder: 3 },
  { code: '0902', name: '幕墙节能工程', level: 2, parentCode: '09', sortOrder: 2 },
  { code: '090201', name: '透明幕墙节能', level: 3, parentCode: '0902', sortOrder: 1 },
  { code: '090202', name: '非透明幕墙节能', level: 3, parentCode: '0902', sortOrder: 2 },
  { code: '0903', name: '门窗节能工程', level: 2, parentCode: '09', sortOrder: 3 },
  { code: '090301', name: '外门窗节能', level: 3, parentCode: '0903', sortOrder: 1 },
  { code: '090302', name: '天窗节能', level: 3, parentCode: '0903', sortOrder: 2 },
  { code: '090303', name: '遮阳设施', level: 3, parentCode: '0903', sortOrder: 3 },
  { code: '0904', name: '屋面节能工程', level: 2, parentCode: '09', sortOrder: 4 },
  { code: '0905', name: '地面节能工程', level: 2, parentCode: '09', sortOrder: 5 },
  { code: '0906', name: '供暖节能工程', level: 2, parentCode: '09', sortOrder: 6 },
  { code: '0907', name: '通风与空调节能工程', level: 2, parentCode: '09', sortOrder: 7 },
  { code: '0908', name: '空调与供暖系统冷热源及管网节能工程', level: 2, parentCode: '09', sortOrder: 8 },
  { code: '0909', name: '配电与照明节能工程', level: 2, parentCode: '09', sortOrder: 9 },
  { code: '09010', name: '监测与控制节能工程', level: 2, parentCode: '09', sortOrder: 10 },
  { code: '09011', name: '地源热泵换热系统节能工程', level: 2, parentCode: '09', sortOrder: 11 },
  { code: '09012', name: '太阳能光热系统节能工程', level: 2, parentCode: '09', sortOrder: 12 },
  { code: '09013', name: '太阳能光伏节能工程', level: 2, parentCode: '09', sortOrder: 13 },

  // ==========================================
  // 十、电梯工程
  // ==========================================
  { code: '10', name: '电梯工程', level: 1, parentCode: '', sortOrder: 10 },
  { code: '1001', name: '电力驱动的曳引式或强制式电梯', level: 2, parentCode: '10', sortOrder: 1 },
  { code: '100101', name: '设备进场验收', level: 3, parentCode: '1001', sortOrder: 1 },
  { code: '100102', name: '土建交接检验', level: 3, parentCode: '1001', sortOrder: 2 },
  { code: '100103', name: '驱动主机安装', level: 3, parentCode: '1001', sortOrder: 3 },
  { code: '100104', name: '导轨安装', level: 3, parentCode: '1001', sortOrder: 4 },
  { code: '100105', name: '门系统安装', level: 3, parentCode: '1001', sortOrder: 5 },
  { code: '100106', name: '轿厢安装', level: 3, parentCode: '1001', sortOrder: 6 },
  { code: '100107', name: '对重安装', level: 3, parentCode: '1001', sortOrder: 7 },
  { code: '100108', name: '安全部件安装', level: 3, parentCode: '1001', sortOrder: 8 },
  { code: '100109', name: '悬挂装置安装', level: 3, parentCode: '1001', sortOrder: 9 },
  { code: '100110', name: '随行电缆安装', level: 3, parentCode: '1001', sortOrder: 10 },
  { code: '100111', name: '电气装置安装', level: 3, parentCode: '1001', sortOrder: 11 },
  { code: '100112', name: '整机安装验收', level: 3, parentCode: '1001', sortOrder: 12 },
  { code: '1002', name: '液压电梯', level: 2, parentCode: '10', sortOrder: 2 },
  { code: '1003', name: '自动扶梯和自动人行道', level: 2, parentCode: '10', sortOrder: 3 },

  // ==========================================
  // 十一、市政基础设施工程（GB 55032-2022新增范围）
  // ==========================================
  { code: '11', name: '市政基础设施工程', level: 1, parentCode: '', sortOrder: 11 },
  { code: '1101', name: '城镇道路工程', level: 2, parentCode: '11', sortOrder: 1 },
  { code: '110101', name: '路基', level: 3, parentCode: '1101', sortOrder: 1 },
  { code: '110102', name: '基层', level: 3, parentCode: '1101', sortOrder: 2 },
  { code: '110103', name: '面层（沥青/水泥混凝土）', level: 3, parentCode: '1101', sortOrder: 3 },
  { code: '110104', name: '广场与停车场', level: 3, parentCode: '1101', sortOrder: 4 },
  { code: '110105', name: '人行道', level: 3, parentCode: '1101', sortOrder: 5 },
  { code: '110106', name: '挡土墙', level: 3, parentCode: '1101', sortOrder: 6 },
  { code: '110107', name: '附属构筑物', level: 3, parentCode: '1101', sortOrder: 7 },
  { code: '1102', name: '城市桥梁工程', level: 2, parentCode: '11', sortOrder: 2 },
  { code: '110201', name: '地基与基础', level: 3, parentCode: '1102', sortOrder: 1 },
  { code: '110202', name: '墩台', level: 3, parentCode: '1102', sortOrder: 2 },
  { code: '110203', name: '盖梁', level: 3, parentCode: '1102', sortOrder: 3 },
  { code: '110204', name: '支座', level: 3, parentCode: '1102', sortOrder: 4 },
  { code: '110205', name: '桥跨承重结构', level: 3, parentCode: '1102', sortOrder: 5 },
  { code: '110206', name: '桥面系', level: 3, parentCode: '1102', sortOrder: 6 },
  { code: '110207', name: '附属结构', level: 3, parentCode: '1102', sortOrder: 7 },
  { code: '110208', name: '装饰与装修', level: 3, parentCode: '1102', sortOrder: 8 },
  { code: '1103', name: '给排水管道工程', level: 2, parentCode: '11', sortOrder: 3 },
  { code: '110301', name: '管道开槽施工', level: 3, parentCode: '1103', sortOrder: 1 },
  { code: '110302', name: '管道不开槽施工', level: 3, parentCode: '1103', sortOrder: 2 },
  { code: '110303', name: '管道附属构筑物', level: 3, parentCode: '1103', sortOrder: 3 },
  { code: '1104', name: '给排水构筑物工程', level: 2, parentCode: '11', sortOrder: 4 },
  { code: '110401', name: '水处理构筑物', level: 3, parentCode: '1104', sortOrder: 1 },
  { code: '110402', name: '泵房', level: 3, parentCode: '1104', sortOrder: 2 },
  { code: '110403', name: '调蓄构筑物', level: 3, parentCode: '1104', sortOrder: 3 },
  { code: '1105', name: '隧道工程', level: 2, parentCode: '11', sortOrder: 5 },
  { code: '110501', name: '明挖隧道', level: 3, parentCode: '1105', sortOrder: 1 },
  { code: '110502', name: '盾构隧道', level: 3, parentCode: '1105', sortOrder: 2 },
  { code: '110503', name: '沉管隧道', level: 3, parentCode: '1105', sortOrder: 3 },
  { code: '110504', name: '顶管隧道', level: 3, parentCode: '1105', sortOrder: 4 },
];

/** Default email settings to seed */
const DEFAULT_SETTINGS = [
  { key: 'email_provider', value: 'resend' },
  { key: 'resend_api_key', value: '' },
  { key: 'resend_from_email', value: '' },
  { key: 'smtp_host', value: '' },
  { key: 'smtp_port', value: '465' },
  { key: 'smtp_user', value: '' },
  { key: 'smtp_pass', value: '' },
];

// ==================== POST: Seed initial data ====================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { env, request } = context;
    const body = await request.json() as {
      force?: boolean;
      skip_categories?: boolean;
      skip_settings?: boolean;
      skip_company?: boolean;
      org_data?: any;
    };

    const results: {
      categories?: { seeded: number; skipped: boolean };
      settings?: { seeded: number; skipped: boolean };
      company?: { created: boolean; name?: string | null };
      orgNodes?: { company: number; divisions: number; projects: number };
      staff?: { seeded: number; errors: number; skipped: number };
    } = {};

    // ==================== Seed Categories ====================
    if (!body.skip_categories) {
      // Check if categories already exist
      const checkUrl = new URL(supabaseUrl(env, 'sub_project_categories'));
      checkUrl.searchParams.set('select', 'id');
      checkUrl.searchParams.set('limit', '1');

      const checkResponse = await fetch(checkUrl.toString(), {
        method: 'GET',
        headers: supabaseHeaders(env),
      });

      if (checkResponse.ok) {
        const existing = await checkResponse.json() as unknown[];
        if (existing.length > 0 && !body.force) {
          results.categories = { seeded: 0, skipped: true };
        } else {
          // Clear existing categories if forced
          if (existing.length > 0 && body.force) {
            const clearUrl = new URL(supabaseUrl(env, 'sub_project_categories'));
            clearUrl.searchParams.set('id', 'neq.00000000-0000-0000-0000-000000000000');
            await fetch(clearUrl.toString(), {
              method: 'DELETE',
              headers: supabaseHeaders(env),
            });
          }

          // Build categories with UUIDs and parent references
          const codeToId = new Map<string, string>();
          const rows: Array<{
            id: string;
            code: string;
            name: string;
            parent_id: string | null;
            level: number;
            sort_order: number;
          }> = [];

          for (const cat of SEED_CATEGORIES) {
            const id = crypto.randomUUID();
            codeToId.set(cat.code, id);
            const parentId = cat.parentCode ? codeToId.get(cat.parentCode) || null : null;
            rows.push({
              id,
              code: cat.code,
              name: cat.name,
              parent_id: parentId,
              level: cat.level,
              sort_order: cat.sortOrder,
            });
          }

          // Insert in batches of 100
          const batchSize = 100;
          let seededCount = 0;
          for (let i = 0; i < rows.length; i += batchSize) {
            const batch = rows.slice(i, i + batchSize);
            const insertResponse = await fetch(supabaseUrl(env, 'sub_project_categories'), {
              method: 'POST',
              headers: supabaseHeaders(env),
              body: JSON.stringify(batch),
            });
            if (insertResponse.ok) {
              seededCount += batch.length;
            } else {
              const errorText = await insertResponse.text();
              console.error(`Failed to seed categories batch ${i}:`, errorText);
            }
          }

          results.categories = { seeded: seededCount, skipped: false };
        }
      }
    }

    // ==================== Seed Settings (into system_configs) ====================
    if (!body.skip_settings) {
      const existingSettings: Record<string, boolean> = {};

      // Check existing settings in system_configs
      const settingsCheckUrl = new URL(supabaseUrl(env, 'system_configs'));
      settingsCheckUrl.searchParams.set('select', 'key');

      const settingsCheckResponse = await fetch(settingsCheckUrl.toString(), {
        method: 'GET',
        headers: supabaseHeaders(env),
      });

      if (settingsCheckResponse.ok) {
        const existing = await settingsCheckResponse.json() as Array<{ key: string }>;
        for (const s of existing) {
          existingSettings[s.key] = true;
        }
      }

      const newSettings = DEFAULT_SETTINGS.filter(s => !existingSettings[s.key]);
      if (newSettings.length > 0) {
        const settingsRows = newSettings.map(s => ({
          key: s.key,
          value: s.value,
          description: '',
        }));

        const insertResponse = await fetch(supabaseUrl(env, 'system_configs'), {
          method: 'POST',
          headers: supabaseHeaders(env),
          body: JSON.stringify(settingsRows),
        });

        if (insertResponse.ok) {
          results.settings = { seeded: newSettings.length, skipped: false };
        } else {
          results.settings = { seeded: 0, skipped: true };
        }
      } else {
        results.settings = { seeded: 0, skipped: true };
      }
    }

    // ==================== Seed Org Structure + Staff ====================
    try {
      let orgData: any = body.org_data || null;

      if (orgData) {
        // ---- Seed Company ----
        let companyId: string | null = null;
        if (orgData.company) {
          const co = orgData.company;
          // Check if company exists by code
          const coCheckUrl = new URL(supabaseUrl(env, 'qns_org_nodes'));
          coCheckUrl.searchParams.set('select', 'id');
          coCheckUrl.searchParams.set('code', `eq.${co.code}`);
          coCheckUrl.searchParams.set('level', 'eq.company');
          const coCheckRes = await fetch(coCheckUrl.toString(), { headers: supabaseHeaders(env) });
          if (coCheckRes.ok) {
            const coExisting = await coCheckRes.json() as Array<{ id: string }>;
            if (coExisting.length > 0) {
              companyId = coExisting[0].id;
            } else {
              const coInsert = await fetch(supabaseUrl(env, 'qns_org_nodes'), {
                method: 'POST',
                headers: { ...supabaseHeaders(env), 'Prefer': 'return=representation' },
                body: JSON.stringify({ code: co.code, name: co.name, level: 'company', parent_id: null, is_active: true }),
              });
              if (coInsert.ok) {
                const coResult = await coInsert.json() as Array<{ id: string }>;
                companyId = coResult[0]?.id || null;
              }
            }
          }
        }

        // ---- Seed Divisions ----
        const codeToId = new Map<string, string>();
        if (companyId) codeToId.set(orgData.company.code, companyId);
        let divCount = 0;

        if (orgData.divisions && companyId) {
          for (const div of orgData.divisions) {
            // Check if division exists
            const dCheckUrl = new URL(supabaseUrl(env, 'qns_org_nodes'));
            dCheckUrl.searchParams.set('select', 'id');
            dCheckUrl.searchParams.set('code', `eq.${div.code}`);
            const dRes = await fetch(dCheckUrl.toString(), { headers: supabaseHeaders(env) });
            if (dRes.ok) {
              const dExisting = await dRes.json() as Array<{ id: string }>;
              if (dExisting.length > 0) {
                codeToId.set(div.code, dExisting[0].id);
                divCount++;
                continue;
              }
            }
            const dInsert = await fetch(supabaseUrl(env, 'qns_org_nodes'), {
              method: 'POST',
              headers: { ...supabaseHeaders(env), 'Prefer': 'return=representation' },
              body: JSON.stringify({ code: div.code, name: div.name, level: 'division', parent_id: companyId, is_active: true }),
            });
            if (dInsert.ok) {
              const dResult = await dInsert.json() as Array<{ id: string }>;
              codeToId.set(div.code, dResult[0]?.id || '');
              divCount++;
            }
          }
        }

        // ---- Seed Projects ----
        let projCount = 0;
        if (orgData.projects) {
          const projBatch: Array<{ id: string; code: string; name: string; level: string; parent_id: string }> = [];
          for (const proj of orgData.projects) {
            const parentId = codeToId.get(proj.divisionCode);
            if (!parentId) continue;
            // Check if project exists
            const pCheckUrl = new URL(supabaseUrl(env, 'qns_org_nodes'));
            pCheckUrl.searchParams.set('select', 'id');
            pCheckUrl.searchParams.set('code', `eq.${proj.code}`);
            const pRes = await fetch(pCheckUrl.toString(), { headers: supabaseHeaders(env) });
            if (pRes.ok) {
              const pExisting = await pRes.json() as Array<{ id: string }>;
              if (pExisting.length > 0) {
                codeToId.set(proj.code, pExisting[0].id);
                projCount++;
                continue;
              }
            }
            const projId = crypto.randomUUID();
            codeToId.set(proj.code, projId);
            projBatch.push({ id: projId, code: proj.code, name: proj.name, level: 'project', parent_id: parentId });
          }
          // Batch insert
          if (projBatch.length > 0) {
            const pInsert = await fetch(supabaseUrl(env, 'qns_org_nodes'), {
              method: 'POST',
              headers: { ...supabaseHeaders(env), 'Prefer': 'return=representation' },
              body: JSON.stringify(projBatch.map(p => ({ ...p, is_active: true }))),
            });
            if (pInsert.ok) projCount += projBatch.length;
          }
        }

        results.orgNodes = { company: companyId ? 1 : 0, divisions: divCount, projects: projCount };

        // ---- Seed Staff (batch approach to avoid CF Function CPU timeout) ----
        let staffSeeded = 0, staffErrors = 0, staffSkipped = 0;
        if (orgData.personnel && orgData.personnel.length > 0) {
          // Step 1: Fetch all existing employee_ids in a single query
          const existingIds = new Set<string>();
          try {
            const allCodes = orgData.personnel.map(p => p.code);
            // Supabase supports IN filter: employee_id=in.(code1,code2,...)
            const sCheckUrl = new URL(supabaseUrl(env, 'staff'));
            sCheckUrl.searchParams.set('select', 'employee_id');
            // Process in chunks of 50 to avoid URL too long
            for (let i = 0; i < allCodes.length; i += 50) {
              const chunk = allCodes.slice(i, i + 50);
              const chunkUrl = new URL(sCheckUrl.toString());
              chunkUrl.searchParams.set('employee_id', `in.(${chunk.join(',')})`);
              const cRes = await fetch(chunkUrl.toString(), { headers: supabaseHeaders(env) });
              if (cRes.ok) {
                const rows = await cRes.json() as Array<{ employee_id: string }>;
                for (const row of rows) existingIds.add(row.employee_id);
              }
            }
          } catch {
            // If batch check fails, proceed anyway
          }

          // Step 2: Insert new staff in batches of 50
          const toInsert = orgData.personnel.filter(p => !existingIds.has(p.code));
          staffSkipped = orgData.personnel.length - toInsert.length;

          // Determine schema mode: try full schema first, fallback to basic
          let useFullSchema = true;

          for (let i = 0; i < toInsert.length; i += 50) {
            const batch = toInsert.slice(i, i + 50);
            const staffRows = batch.map(person => {
              // Role based on postType (岗位)
              const postType = person.postType || person.position || '';
              const staffRole = postType === '分管领导' ? 'director' : postType === '部门负责人' ? 'manager' : 'staff';
              // Resolve FK references using codeToId map built during org node seeding
              const divId = person.divisionCode ? codeToId.get(person.divisionCode) : undefined;
              const projId = person.projectCode ? codeToId.get(person.projectCode) : undefined;

              if (useFullSchema) {
                return {
                  employee_id: person.code,
                  name: person.name,
                  post_type: person.postType || '',
                  title: person.title || '',
                  emp_type: person.empType || '',
                  building_area: person.buildingArea || '',
                  role: staffRole,
                  is_active: true,
                  // FK references to qns_org_nodes
                  ...(companyId ? { organization_id: companyId } : {}),
                  ...(divId ? { division_id: divId } : {}),
                  ...(projId ? { project_id: projId } : {}),
                };
              } else {
                // Fallback: basic schema without new columns
                return {
                  employee_id: person.code,
                  name: person.name,
                  title: person.title || '',
                  role: staffRole,
                  is_active: true,
                  ...(divId ? { division_id: divId } : {}),
                  ...(projId ? { project_id: projId } : {}),
                };
              }
            });
            try {
              const sInsert = await fetch(supabaseUrl(env, 'staff'), {
                method: 'POST',
                headers: supabaseHeaders(env),
                body: JSON.stringify(staffRows),
              });
              if (sInsert.ok) {
                staffSeeded += batch.length;
              } else {
                const errText = await sInsert.text();
                // Check if error is about missing column
                if (errText.includes('does not exist') && useFullSchema) {
                  console.warn('Staff table missing new columns, falling back to basic schema');
                  useFullSchema = false;
                  // Retry this batch with basic schema
                  i -= 50; // will re-process this batch
                  continue;
                }
                console.error(`Staff insert batch ${i} error:`, errText);
                staffErrors += batch.length;
              }
            } catch (insertErr) {
              console.error(`Staff insert batch ${i} exception:`, insertErr);
              staffErrors += batch.length;
            }
          }

          // Add migration reminder if using basic schema
          if (!useFullSchema) {
            (results as Record<string, unknown>).migrationNeeded = true;
            (results as Record<string, unknown>).migrationSql = [
              'ALTER TABLE staff ADD COLUMN IF NOT EXISTS post_type TEXT;',
              'ALTER TABLE staff ADD COLUMN IF NOT EXISTS emp_type TEXT;',
              'ALTER TABLE staff ADD COLUMN IF NOT EXISTS building_area TEXT;',
              'CREATE INDEX IF NOT EXISTS idx_staff_post_type ON staff(post_type);',
              'CREATE INDEX IF NOT EXISTS idx_staff_emp_type ON staff(emp_type);',
            ];
          }
        }
        results.staff = { seeded: staffSeeded, errors: staffErrors, skipped: staffSkipped };
      }
    } catch (orgErr) {
      console.error('Org/staff seeding error (non-fatal):', orgErr);
    }

    // ==================== Check Default Company (read-only, QMS manages this) ====================
    if (!body.skip_company) {
      const companyCheckUrl = new URL(supabaseUrl(env, 'qns_org_nodes'));
      companyCheckUrl.searchParams.set('select', 'id,name');
      companyCheckUrl.searchParams.set('limit', '1');

      const companyCheckResponse = await fetch(companyCheckUrl.toString(), {
        method: 'GET',
        headers: supabaseHeaders(env),
      });

      if (companyCheckResponse.ok) {
        const existingCompany = await companyCheckResponse.json() as unknown[];
        results.company = { created: existingCompany.length > 0, name: existingCompany.length > 0 ? (existingCompany[0] as Record<string, unknown>).name : null };
      }
    }

    return jsonResponse({
      success: true,
      message: '种子数据初始化完成',
      results,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Seed error:', error);
    return errorResponse(message, 500);
  }
};

// ==================== OPTIONS: CORS preflight ====================
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};
