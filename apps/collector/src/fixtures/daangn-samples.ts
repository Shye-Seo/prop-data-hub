/**
 * 당근 부동산 목록 응답 표본(GraphQL).
 *
 * 웹 화면이 받는 형태(edges[].node)를 그대로 두었다. 가격은 원 단위 숫자, 등록일은 ISO 문자열이다.
 * status가 DELETED인 매물은 파서가 건너뛴다(삭제된 매물을 급매로 세지 않기 위해).
 */
export interface DaangnSampleNode {
  id: string;
  title: string;
  description: string;
  /** 매매가(원). */
  price: number | null;
  deposit: number | null;
  monthlyRent: number | null;
  area: number;
  dedicatedArea: number;
  floor: number;
  totalFloor: number;
  createdAt: string;
  updatedAt: string;
  status: string;
  isDirectTrade: boolean;
  complexName: string | null;
  tradeType: string;
  propertyType: string;
  seller: { nickname: string; type: string };
  location: { dongName: string };
}

const DAEYEON_NODES: DaangnSampleNode[] = [
  {
    id: 'dr-88213',
    title: '대연동 오피스텔 급매',
    description: '급매 · 즉시 입주 · 주차 가능',
    price: 168_000_000,
    deposit: null,
    monthlyRent: null,
    area: 52.4,
    dedicatedArea: 39.6,
    floor: 7,
    totalFloor: 15,
    createdAt: '2026-11-24T01:10:00.000Z',
    updatedAt: '2026-11-28T23:00:00.000Z',
    status: 'ACTIVE',
    isDirectTrade: true,
    complexName: '대연동 오피스텔',
    tradeType: 'SALE',
    propertyType: 'OFFICETEL',
    seller: { nickname: '대연주민', type: 'USER' },
    location: { dongName: '대연동' },
  },
  {
    id: 'dr-88214',
    title: '대연동 빌라 2층',
    description: '리모델링 · 남향 · 조용한 주택가',
    price: 205_000_000,
    deposit: null,
    monthlyRent: null,
    area: 68.2,
    dedicatedArea: 52.8,
    floor: 2,
    totalFloor: 4,
    createdAt: '2026-11-17T05:30:00.000Z',
    updatedAt: '2026-11-27T02:00:00.000Z',
    status: 'ACTIVE',
    isDirectTrade: true,
    complexName: null,
    tradeType: 'SALE',
    propertyType: 'VILLA',
    seller: { nickname: '대연집주인', type: 'USER' },
    location: { dongName: '대연동' },
  },
  {
    id: 'dr-88215',
    title: '대연동 오피스텔 전세',
    description: '전세 · 즉시 입주',
    price: null,
    deposit: 210_000_000,
    monthlyRent: 0,
    area: 45.1,
    dedicatedArea: 33.4,
    floor: 9,
    totalFloor: 15,
    createdAt: '2026-11-20T08:00:00.000Z',
    updatedAt: '2026-11-29T00:30:00.000Z',
    status: 'ACTIVE',
    isDirectTrade: false,
    complexName: '대연동 오피스텔',
    tradeType: 'JEONSE',
    propertyType: 'OFFICETEL',
    seller: { nickname: '대연공인중개', type: 'AGENT' },
    location: { dongName: '대연동' },
  },
  {
    id: 'dr-88216',
    title: '대연동 빌라 급처',
    description: '급처 · 가격 조정 · 즉시 거래',
    price: 189_000_000,
    deposit: null,
    monthlyRent: null,
    area: 58.3,
    dedicatedArea: 44.6,
    floor: 3,
    totalFloor: 4,
    createdAt: '2026-11-13T02:20:00.000Z',
    updatedAt: '2026-11-28T10:00:00.000Z',
    status: 'ACTIVE',
    isDirectTrade: true,
    complexName: null,
    tradeType: 'SALE',
    propertyType: 'VILLA',
    seller: { nickname: '대연주민2', type: 'USER' },
    location: { dongName: '대연동' },
  },
  {
    id: 'dr-88217',
    title: '대연동 오피스텔(거래 완료)',
    description: '거래 완료된 매물',
    price: 155_000_000,
    deposit: null,
    monthlyRent: null,
    area: 41.2,
    dedicatedArea: 30.9,
    floor: 5,
    totalFloor: 15,
    createdAt: '2026-11-02T02:00:00.000Z',
    updatedAt: '2026-11-25T02:00:00.000Z',
    status: 'DELETED',
    isDirectTrade: false,
    complexName: null,
    tradeType: 'SALE',
    propertyType: 'OFFICETEL',
    seller: { nickname: '대연공인중개', type: 'AGENT' },
    location: { dongName: '대연동' },
  },
];

/** regionId별 표본. 등록되지 않은 동네는 빈 목록. */
export function sampleDaangnResponse(regionId: string, page = 1): {
  data: {
    realtyListings: {
      totalCount: number;
      edges: Array<{ node: DaangnSampleNode }>;
    };
  };
} {
  if (regionId !== '1168') {
    return { data: { realtyListings: { totalCount: 0, edges: [] } } };
  }
  if (page > 1) {
    return { data: { realtyListings: { totalCount: DAEYEON_NODES.length, edges: [] } } };
  }
  return {
    data: {
      realtyListings: {
        totalCount: DAEYEON_NODES.length,
        edges: DAEYEON_NODES.map((node) => ({ node })),
      },
    },
  };
}
