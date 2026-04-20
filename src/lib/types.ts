// 质量整改通知单系统 - TypeScript 类型定义

export interface IssuePhoto {
  id: string;
  dataUrl: string; // base64 data URL
  fileName: string;
}

export interface IssueItem {
  id: string;
  description: string; // 隐患描述
  problemNature: string; // 问题性质
  responsiblePerson: string; // 责任人
  completionDate: string; // 完成时间
  photos: IssuePhoto[]; // 整改前照片
  rectificationMeasures: string; // 整改措施
  similarProblemCount: string; // 自检类似问题数量
  subProjectCategory?: string; // 分部工程ID（可覆盖表头）
  subProjectSubCategory?: string; // 子分部工程ID
}

export interface IssueCategory {
  id: string;
  name: string; // e.g. "一、现场问题"
  issues: IssueItem[];
}

export interface BasicInfo {
  projectName: string; // 工程名称及编码
  projectSituation: string; // 项目基本情况
  receivingUnit: string; // 接收单位
  receiver: string; // 接收人
  inspectionUnit: string; // 检查单位（逗号分隔）
  inspector: string; // 检查人
  inspectionDate: string; // 检查日期
  completionDeadline: string; // 完成期限
  verifier: string; // 指定验证人
  contentPrefix: string; // 整改内容前缀
}

export interface NoticeFormData {
  basicInfo: BasicInfo;
  categories: IssueCategory[];
}

export const DEFAULT_BASIC_INFO: BasicInfo = {
  projectName: '',
  projectSituation: '',
  receivingUnit: '',
  receiver: '',
  inspectionUnit: '',
  inspector: '',
  inspectionDate: '',
  completionDeadline: '',
  verifier: '',
  contentPrefix: '', // 将在创建表单时自动填入当前年月
};

export function createIssueItem(): IssueItem {
  return {
    id: crypto.randomUUID(),
    description: '',
    problemNature: '',
    responsiblePerson: '',
    completionDate: '',
    photos: [],
    rectificationMeasures: '',
    similarProblemCount: '',
    subProjectCategory: undefined,
    subProjectSubCategory: undefined,
  };
}

export function createIssueCategory(index: number): IssueCategory {
  const chineseNumbers = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  const num = chineseNumbers[index] || String(index + 1);
  return {
    id: crypto.randomUUID(),
    name: `${num}、`,
    issues: [createIssueItem()],
  };
}

export function createDefaultFormData(): NoticeFormData {
  // 自动生成整改内容前缀：填入当前年月
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const contentPrefix = `在${year}年${month}月检查中，发现如下问题：`;
  return {
    basicInfo: { ...DEFAULT_BASIC_INFO, contentPrefix },
    categories: [createIssueCategory(0)],
  };
}
