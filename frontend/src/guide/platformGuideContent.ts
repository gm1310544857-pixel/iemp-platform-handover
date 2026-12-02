import type { Language } from '../i18n/Language';
import type { GuideTopic } from './types';

export const platformGuideContent: Record<Language, {start: GuideTopic; training: GuideTopic; quotation: GuideTopic}> = {
  'zh-CN': {
    start: {
      id: 'start',
      title: '从平台首页开始',
      steps: [
        '打开工业化工程管理平台首页。在「选择工作模块」下可直接进入任一工作区。点击「使用说明」打开本手册。',
        '在说明目录选择模块和功能。按编号完成各项操作，点击截图可放大查看按钮与字段位置。',
        '阅读后点击「打开工作区」进入相应模块。工作区顶部可切换模块，也可通过「平台首页」回到导航页。',
        '点击平台右上角 EN 或 ZH，可同时切换导航、各工作区和使用说明的语言。截图以中文界面为例。',
        '默认本地工作区打开即可使用。标准工时与产线优化、包装方案设计可进入各自的工作台。工业化培训和报价当前可查看模块页面和配置状态。',
      ],
      images: [{file:'getting-started.webp', caption:'平台首页的「使用说明」入口和四个工作模块。'}],
    },
    training: {
      id: 'training-status',
      title: '进入工业化培训',
      steps: [
        '在平台首页点击「工业化培训」卡片，或在平台顶部导航选择「工业化培训」。',
        '确认页面标题为「工业化培训」，查看页面中的「待配置」状态。',
        '点击顶部「平台首页」返回导航页，或从顶部导航进入其他工作区。',
      ],
      images: [{file:'training.webp', caption:'工业化培训入口打开后的「待配置」页面。'}],
      note: '当前版本已开放模块入口。课程、资料和学习流程待配置。',
    },
    quotation: {
      id: 'quotation-status',
      title: '进入报价',
      steps: [
        '在平台首页点击「报价」卡片，或在平台顶部导航选择「报价」。',
        '确认页面标题为「报价」，查看页面中的「待配置」状态。',
        '点击顶部「平台首页」返回导航页，或从顶部导航进入其他工作区。',
      ],
      images: [{file:'quotation.webp', caption:'报价入口打开后的「待配置」页面。'}],
      note: '当前版本已开放模块入口。项目成本测算及报价业务流程待配置。',
    },
  },
  en: {
    start: {
      id: 'start',
      title: 'Start from the platform home',
      steps: [
        'Open the Industrial Engineering Management Platform home. Under “Choose a workspace,” open any workspace. Select “User guide” to open this manual.',
        'Choose a workspace and topic from the contents. Follow the numbered steps and select a screenshot for a closer look at the controls and fields.',
        'Select “Open workspace” to go to the workspace described. Use the header to switch workspaces or select “Platform home” to return.',
        'Use EN or ZH in the platform header to switch the navigation, workspaces, and guide together. Screenshots show the Chinese interface.',
        'The default local workspace opens directly. Standard Time & Line Balancing and Packaging Design each have a dashboard. The Industrialization Training and Quotation pages show their setup status.',
      ],
      images: [{file:'getting-started.webp', caption:'The User guide link and the four workspaces on the platform home.'}],
    },
    training: {
      id: 'training-status',
      title: 'Open Industrialization Training',
      steps: [
        'Select the “Industrialization Training” card on the platform home or choose “Industrialization Training” in the header.',
        'Check that the page is titled “Industrialization Training” and displays the “Not configured” status.',
        'Select “Platform home” to go back or choose another workspace in the header.',
      ],
      images: [{file:'training.webp', caption:'Industrialization Training with the Not configured status.'}],
      note: 'Pending setup for training courses, materials, and learning workflows.',
    },
    quotation: {
      id: 'quotation-status',
      title: 'Open Quotation',
      steps: [
        'Select the “Quotation” card on the platform home or choose “Quotation” in the header.',
        'Check that the page is titled “Quotation” and displays the “Not configured” status.',
        'Select “Platform home” to go back or choose another workspace in the header.',
      ],
      images: [{file:'quotation.webp', caption:'Quotation with the Not configured status.'}],
      note: 'Pending setup for project cost estimation and quotation workflows.',
    },
  },
};
