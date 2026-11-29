/**
 * 네이버 부동산 단지 매물 응답 표본.
 *
 * 필드 이름·단위는 2026-11에 사이트가 실제로 쓰는 형태를 따랐다(만원 단위 문자열 "12억 8,500",
 * floorInfo "12/25", articleConfirmYmd "2026.11.27."). 값은 화면·파서 검증용 대표 표본이며 실제 매물이 아니다.
 */
export interface NaverSampleArticle {
  articleNo: string;
  articleName: string;
  complexNo: string;
  complexName: string;
  dealOrWarrantPrc: string;
  warrantPrc?: string;
  area1: number;
  area2: number;
  floorInfo: string;
  articleConfirmYmd: string;
  articleRegistrationDate?: string;
  realtorName?: string;
  articleFeatureDesc: string;
  tradeTypeName: string;
  realEstateTypeName: string;
  priceChangeYn?: string;
  [key: string]: unknown;
}

const MUNHYEON_ARTICLES: NaverSampleArticle[] = [
  {
    articleNo: '2612345678',
    articleName: '문현베스티움 84㎡',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '12억 8,500',
    area1: 101.2,
    area2: 84.98,
    floorInfo: '12/29',
    articleConfirmYmd: '2026.11.27.',
    articleRegistrationDate: '2026.11.21.',
    realtorName: '문현공인중개사',
    articleFeatureDesc: '남향 · 즉시 입주 가능 · 학군 인접 · 급매',
    tradeTypeName: '매매',
    realEstateTypeName: '아파트',
    priceChangeYn: 'Y',
  },
  {
    articleNo: '2612345679',
    articleName: '문현베스티움 59㎡',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '8억 9,000',
    area1: 74.5,
    area2: 59.94,
    floorInfo: '7/29',
    articleConfirmYmd: '2026.11.28.',
    articleRegistrationDate: '2026.11.24.',
    realtorName: '서면역부동산',
    articleFeatureDesc: '리모델링 완료 · 올수리 · 주차 2대',
    tradeTypeName: '매매',
    realEstateTypeName: '아파트',
  },
  {
    articleNo: '2612345680',
    articleName: '문현베스티움 84㎡',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '12억 3,000',
    area1: 101.2,
    area2: 84.98,
    floorInfo: '3/29',
    articleConfirmYmd: '2026.11.20.',
    realtorName: '문현공인중개사',
    articleFeatureDesc: '로얄층 아님 · 채광 양호 · 가격 조정',
    tradeTypeName: '매매',
    realEstateTypeName: '아파트',
  },
  {
    articleNo: '2612345681',
    articleName: '문현베스티움 101㎡',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '15억 2,000',
    area1: 124.8,
    area2: 101.97,
    floorInfo: '21/29',
    articleConfirmYmd: '2026.11.25.',
    realtorName: '해운대센텀공인',
    articleFeatureDesc: '바다 조망 · 고층 · 주차 2대',
    tradeTypeName: '매매',
    realEstateTypeName: '아파트',
  },
  {
    articleNo: '2612345682',
    articleName: '문현베스티움 59㎡ 전세',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '4억 2,000',
    warrantPrc: '4억 2,000',
    area1: 74.5,
    area2: 59.94,
    floorInfo: '9/29',
    articleConfirmYmd: '2026.11.26.',
    realtorName: '문현공인중개사',
    articleFeatureDesc: '전세 · 즉시 입주 · 남향',
    tradeTypeName: '전세',
    realEstateTypeName: '아파트',
  },
  {
    articleNo: '2612345683',
    articleName: '문현베스티움 84㎡ 직거래',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '12억 1,000',
    area1: 101.2,
    area2: 84.98,
    floorInfo: '15/29',
    articleConfirmYmd: '2026.11.29.',
    articleFeatureDesc: '소유주 직거래 · 급처 · 즉시 거래',
    tradeTypeName: '매매',
    realEstateTypeName: '아파트',
  },
  // 면적이 비어 있는 매물(파서가 건너뛴다).
  {
    articleNo: '2612345684',
    articleName: '문현베스티움 상가',
    complexNo: '111601',
    complexName: '문현베스티움',
    dealOrWarrantPrc: '5억',
    area1: 0,
    area2: 0,
    floorInfo: '1/29',
    articleConfirmYmd: '2026.11.18.',
    articleFeatureDesc: '상가 · 1층',
    tradeTypeName: '매매',
    realEstateTypeName: '상가',
  },
];

/** complexNo별 표본. 등록된 단지가 아니면 빈 목록을 준다(첫 페이지 종료 조건 확인용). */
export function sampleNaverArticles(complexNo: string, page = 1): {
  articleList: NaverSampleArticle[];
  articleCount: number;
  page: number;
} {
  if (complexNo !== '111601') {
    return { articleList: [], articleCount: 0, page };
  }
  if (page > 1) {
    return { articleList: [], articleCount: MUNHYEON_ARTICLES.length, page };
  }
  return { articleList: MUNHYEON_ARTICLES, articleCount: MUNHYEON_ARTICLES.length, page };
}
