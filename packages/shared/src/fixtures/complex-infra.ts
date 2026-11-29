import type { ComplexInfra } from '../types';

/**
 * 단지 입지 인프라 표본.
 *
 * 단지명·법정동·준공연도·세대수는 공동주택 기본정보(K-apt) 공개값을 따랐고,
 * 입지 점수와 한 줄 근거는 단지 위치와 공개 지도(도시철도역·초등학교·공원·상권)를 기준으로 정리한 표본이다.
 * 실서비스에서는 학교·공원·상권 POI와 역 도보 거리 데이터가 이 표를 대체한다.
 *
 * 점수는 0~100이며 절대 평가가 아니라 같은 축 안의 상대 비교다.
 * - transit: 도시철도역 도보권 여부가 가장 크고, 광역버스·간선버스가 뒤를 받는다.
 * - school: 단지 인접 초등학교(초품아)와 중학교 배정, 학원가 거리를 본다.
 * - park: 공원·수변·산책로 접근. 반려견 가구 추천의 첫 축이다.
 * - living: 대형마트·병원·시장 등 생활 편의와 상권 규모.
 */
export const SAMPLE_COMPLEX_INFRA: Record<string, ComplexInfra> = {
  // ── 남구 문현·대연(2호선·금융단지 축) ──
  'MOLIT-26290-001': {
    transit: { score: 88, anchor: '문현역(2호선)', note: '문현역 도보 5분 · 2호선으로 서면·센텀 직결' },
    school: { score: 82, anchor: '문현초', note: '단지 인접 초등학교 도보권 · 중학교 배정 안정' },
    park: { score: 78, anchor: '황령산 자락', note: '황령산 산책로와 문현근린공원 인접' },
    living: { score: 86, anchor: '문현금융단지', note: '금융단지·대형마트 도보권, 생활 편의 밀집' },
  },
  'MOLIT-26290-002': {
    transit: { score: 80, anchor: '문현역(2호선)', note: '문현역 도보 7분 · 버스 노선 다수' },
    school: { score: 76, anchor: '문현초', note: '초등학교 도보권, 학원가는 차량 5분' },
    park: { score: 74, anchor: '문현근린공원', note: '근린공원·황령산 둘레길 접근' },
    living: { score: 78, anchor: '문현시장', note: '전통시장·마트 도보권' },
  },
  'MOLIT-26290-003': {
    transit: { score: 84, anchor: '문현역(2호선)', note: '문현역 도보 6분 · 2호선 직결' },
    school: { score: 82, anchor: '문현초', note: '초품아(단지 옆 초등학교) · 학원가 인접' },
    park: { score: 76, anchor: '황령산 자락', note: '황령산 자락 산책로 이용 가능' },
    living: { score: 82, anchor: '문현금융단지', note: '금융단지 배후 상권, 병원·마트 도보권' },
  },
  'MOLIT-26290-004': {
    transit: { score: 82, anchor: '문현역(2호선)', note: '문현역 도보 8분, 소형 평형 위주 역세권' },
    school: { score: 70, anchor: null, note: '초등학교 도보권이나 학군 선호도는 중간' },
    park: { score: 72, anchor: '문현근린공원', note: '근린공원 도보권' },
    living: { score: 80, anchor: '문현금융단지', note: '직주근접 수요가 많은 생활권' },
  },
  'MOLIT-26290-005': {
    transit: { score: 70, anchor: '문현역(2호선)', note: '문현역 도보 10분 · 언덕길' },
    school: { score: 62, anchor: null, note: '초등학교 도보권이나 노후 단지' },
    park: { score: 66, anchor: '황령산 자락', note: '산책로 접근은 좋으나 단지 내 조경 노후' },
    living: { score: 70, anchor: '문현시장', note: '시장·마트 이용 가능, 상권 규모는 작음' },
  },
  'MOLIT-26290-006': {
    transit: { score: 84, anchor: '못골역(2호선)', note: '못골역·대연역 도보권' },
    school: { score: 88, anchor: '대연초·부산남중', note: '초·중학교 도보권 학군, 학원가 인접' },
    park: { score: 86, anchor: '대연근린공원', note: '대연근린공원·UN공원 산책권' },
    living: { score: 86, anchor: '대연 상권', note: '경성대·대연 상권, 병원·마트 밀집' },
  },
  'MOLIT-26290-007': {
    transit: { score: 82, anchor: '대연역(2호선)', note: '대연역 도보 6분' },
    school: { score: 84, anchor: '대연초', note: '초등학교 도보권, 중학교 배정 양호' },
    park: { score: 88, anchor: '대연근린공원', note: '근린공원이 단지와 맞닿은 산책 환경' },
    living: { score: 82, anchor: '대연 상권', note: '생활 상권 도보권' },
  },
  'MOLIT-26290-008': {
    transit: { score: 86, anchor: '대연역(2호선)', note: '대연역 도보 5분' },
    school: { score: 86, anchor: '대연초', note: '초품아 수준 도보 거리, 학원가 인접' },
    park: { score: 90, anchor: 'UN기념공원', note: 'UN기념공원·대연근린공원 산책권' },
    living: { score: 84, anchor: '대연 상권', note: '상권·병원 도보권' },
  },
  'MOLIT-26290-009': {
    transit: { score: 88, anchor: '대연역(2호선)', note: '대연역·경성대역 도보권' },
    school: { score: 82, anchor: '대연초', note: '초등학교 도보권, 신축 학군' },
    park: { score: 80, anchor: '대연근린공원', note: '근린공원 도보권' },
    living: { score: 84, anchor: '경성대 상권', note: '대학가·병원·마트 도보권' },
  },
  // ── 해운대 우동·수영(센텀·광안리 수변 축) ──
  'MOLIT-26350-001': {
    transit: { score: 80, anchor: '동백역(2호선)', note: '동백역 도보 8분 · 센텀시티 차량 5분' },
    school: { score: 78, anchor: null, note: '초등학교 도보권, 학군은 보통' },
    park: { score: 96, anchor: '동백섬·해운대해수욕장', note: '동백섬 산책로와 해변 도보권' },
    living: { score: 90, anchor: '센텀시티', note: '백화점·병원·마트가 차량 5분' },
  },
  'MOLIT-26350-002': {
    transit: { score: 84, anchor: '해운대역(2호선)', note: '해운대역·중동역 도보권' },
    school: { score: 80, anchor: null, note: '초등학교 도보권, 학원가 차량 5분' },
    park: { score: 94, anchor: '해운대해수욕장', note: '해변·구남로 산책권' },
    living: { score: 92, anchor: '해운대 상권', note: '시장·병원·마트 도보권' },
  },
  'MOLIT-26350-003': {
    transit: { score: 88, anchor: '센텀시티역(2호선)', note: '센텀시티역 도보 6분' },
    school: { score: 82, anchor: null, note: '초등학교·중학교 도보권' },
    park: { score: 78, anchor: '수영강 산책로', note: '수영강변 산책로 접근' },
    living: { score: 90, anchor: '센텀시티', note: '업무·상업 기능이 모인 생활권' },
  },
  'MOLIT-26500-001': {
    transit: { score: 84, anchor: '광안역(2호선)', note: '광안역 도보 5분' },
    school: { score: 80, anchor: null, note: '초등학교 도보권' },
    park: { score: 92, anchor: '광안리 해변', note: '광안리 해변·수변공원 도보권' },
    living: { score: 86, anchor: '광안리 상권', note: '상권·병원 도보권' },
  },
  'MOLIT-26500-002': {
    transit: { score: 82, anchor: '남천역(2호선)', note: '남천역 도보 5분' },
    school: { score: 74, anchor: null, note: '초등학교 도보권, 노후 학군' },
    park: { score: 90, anchor: '남천해변', note: '남천해변·광안리 산책권' },
    living: { score: 84, anchor: '남천 상권', note: '대형마트·병원 도보권' },
  },
  'MOLIT-26500-003': {
    transit: { score: 78, anchor: '광안역(2호선)', note: '광안역 도보 9분' },
    school: { score: 76, anchor: null, note: '초등학교 도보권' },
    park: { score: 88, anchor: '민락수변공원', note: '민락수변공원·광안리 해변 도보권' },
    living: { score: 82, anchor: '민락 상권', note: '수산시장·마트 도보권' },
  },
  'MOLIT-26500-004': {
    transit: { score: 80, anchor: '수영역(2·3호선)', note: '수영역 도보 9분' },
    school: { score: 78, anchor: null, note: '초등학교 도보권' },
    park: { score: 86, anchor: '민락수변공원', note: '수변공원·광안대교 조망 산책로' },
    living: { score: 84, anchor: '민락 상권', note: '마트·병원 도보권' },
  },
  // ── 부산진 서면·양정·가야(1·2호선 도심 축) ──
  'MOLIT-26230-001': {
    transit: { score: 90, anchor: '양정역(1호선)', note: '양정역 도보 4분 · 부전역 환승권' },
    school: { score: 84, anchor: '양정초', note: '양정초·부산진중 도보권 학군' },
    park: { score: 86, anchor: '부산시민공원', note: '부산시민공원 도보권' },
    living: { score: 82, anchor: '양정 상권', note: '양정역 상권·병원 도보권' },
  },
  'MOLIT-26230-002': {
    transit: { score: 94, anchor: '서면역(1·2호선)', note: '서면역·전포역 도보권, 1·2호선 환승' },
    school: { score: 76, anchor: null, note: '초등학교 도보권, 학원가는 도보 10분' },
    park: { score: 70, anchor: '부산시민공원', note: '시민공원 차량 5분' },
    living: { score: 94, anchor: '서면 상권', note: '서면 상권 중심, 병원·마트 도보권' },
  },
  'MOLIT-26230-003': {
    transit: { score: 84, anchor: '부전역(1호선)', note: '부전역·서면역 도보권' },
    school: { score: 78, anchor: null, note: '초등학교 도보권' },
    park: { score: 80, anchor: '부산시민공원', note: '시민공원·백양산 산책권' },
    living: { score: 78, anchor: '부암 상권', note: '생활 상권 도보권' },
  },
  'MOLIT-26230-004': {
    transit: { score: 72, anchor: '가야역(2호선)', note: '가야역 도보 8분' },
    school: { score: 66, anchor: null, note: '초등학교 도보권, 학군 선호도 낮음' },
    park: { score: 70, anchor: '가야근린공원', note: '근린공원·산책로 접근' },
    living: { score: 72, anchor: '개금 상권', note: '시장·마트 도보권' },
  },
  'MOLIT-26230-006': {
    transit: { score: 90, anchor: '서면역(1·2호선)', note: '서면역 도보 6분' },
    school: { score: 72, anchor: null, note: '초등학교 도보권, 학군은 보통' },
    park: { score: 74, anchor: '부산시민공원', note: '시민공원 차량 5분' },
    living: { score: 90, anchor: '서면 상권', note: '서면 상권 도보권' },
  },
  'MOLIT-26230-005': {
    transit: { score: 68, anchor: '가야역(2호선)', note: '가야역 도보 10분' },
    school: { score: 62, anchor: null, note: '초등학교 도보권, 소규모 단지' },
    park: { score: 66, anchor: '가야근린공원', note: '근린공원 접근' },
    living: { score: 68, anchor: '개금 상권', note: '생활 상권 차량 5분' },
  },
  // ── 동래 온천·사직(1·3·4호선·온천천 축) ──
  'MOLIT-26260-001': {
    transit: { score: 84, anchor: '동래역(1·4호선)', note: '동래역 도보 8분, 1·4호선 환승' },
    school: { score: 92, anchor: '온천초·동래중', note: '초품아·학원가 도보권, 동래 학군' },
    park: { score: 90, anchor: '온천천', note: '온천천 산책로 도보권' },
    living: { score: 88, anchor: '온천장 상권', note: '온천장 상권·병원 도보권' },
  },
  'MOLIT-26260-002': {
    transit: { score: 86, anchor: '명륜역(1호선)', note: '명륜역·동래역 도보권' },
    school: { score: 90, anchor: '온천초', note: '초품아, 중학교 배정 양호' },
    park: { score: 88, anchor: '온천천', note: '온천천변 산책로 도보권' },
    living: { score: 86, anchor: '온천장 상권', note: '상권·병원 도보권' },
  },
  'MOLIT-26260-003': {
    transit: { score: 80, anchor: '사직역(3호선)', note: '사직역 도보 6분' },
    school: { score: 84, anchor: '사직초', note: '초등학교 도보권·중학교 배정 양호' },
    park: { score: 82, anchor: '사직야구장·아시아드', note: '사직야구장·아시아드 주경기장 산책권' },
    living: { score: 80, anchor: '사직 상권', note: '생활 상권·병원 도보권' },
  },
  'MOLIT-26260-004': {
    transit: { score: 82, anchor: '사직역(3호선)', note: '사직역 도보 5분' },
    school: { score: 86, anchor: '사직초', note: '초품아 수준 도보 거리' },
    park: { score: 84, anchor: '아시아드 주경기장', note: '아시아드 공원·산책로 접근' },
    living: { score: 80, anchor: '사직 상권', note: '마트·병원 도보권' },
  },
  'MOLIT-26260-005': {
    transit: { score: 76, anchor: '동래역(1·4호선)', note: '동래역 도보 12분' },
    school: { score: 74, anchor: null, note: '초등학교 도보권, 소규모 단지' },
    park: { score: 76, anchor: '온천천', note: '온천천 산책로 접근' },
    living: { score: 74, anchor: '온천장 상권', note: '상권 차량 5분' },
  },
  'MOLIT-26260-006': {
    transit: { score: 88, anchor: '명륜역(1호선)', note: '명륜역 도보 4분' },
    school: { score: 82, anchor: '명륜초', note: '초등학교 도보권, 학원가 인접' },
    park: { score: 78, anchor: '온천천', note: '온천천 도보권' },
    living: { score: 80, anchor: '명륜 상권', note: '생활 상권 도보권' },
  },
  // ── 연제 연산·거제(1·3호선·배산 축) ──
  'MOLIT-26470-001': {
    transit: { score: 86, anchor: '연산역(1·3호선)', note: '연산역 도보 7분, 1·3호선 환승' },
    school: { score: 88, anchor: '연산초', note: '초품아·학원가 도보권' },
    park: { score: 88, anchor: '배산', note: '배산 둘레길·근린공원 접근' },
    living: { score: 82, anchor: '연산 상권', note: '연산교차로 상권·병원 도보권' },
  },
  'MOLIT-26470-002': {
    transit: { score: 88, anchor: '연산역(1·3호선)', note: '연산역 도보 6분' },
    school: { score: 84, anchor: '연산초', note: '초등학교 도보권, 학군 양호' },
    park: { score: 84, anchor: '배산', note: '배산 산책로 접근' },
    living: { score: 84, anchor: '연산 상권', note: '상권·병원 도보권' },
  },
  'MOLIT-26470-003': {
    transit: { score: 82, anchor: '거제역(3호선)', note: '거제역 도보 6분' },
    school: { score: 78, anchor: null, note: '초등학교 도보권' },
    park: { score: 80, anchor: '배산', note: '배산 자락 산책로 접근' },
    living: { score: 78, anchor: '거제 상권', note: '생활 상권 도보권' },
  },
  'MOLIT-26470-004': {
    transit: { score: 78, anchor: '종합운동장역(3호선)', note: '종합운동장역 도보 8분' },
    school: { score: 82, anchor: null, note: '초등학교 도보권' },
    park: { score: 86, anchor: '아시아드 공원', note: '아시아드 주경기장·공원 접근' },
    living: { score: 76, anchor: '거제 상권', note: '생활 상권 차량 5분' },
  },
  'MOLIT-26470-005': {
    transit: { score: 74, anchor: '연산역(1·3호선)', note: '연산역 도보 12분' },
    school: { score: 72, anchor: null, note: '초등학교 도보권, 소규모 단지' },
    park: { score: 74, anchor: '배산', note: '배산 산책로 접근' },
    living: { score: 72, anchor: '연산 상권', note: '상권 차량 5분' },
  },
  // ── 강서구 명지(국제신도시·오션시티) ──
  'MOLIT-26440-001': {
    transit: { score: 62, anchor: '명지국제신도시', note: '도시철도 미연결 · 광역버스·김해공항 차량 20분' },
    school: { score: 80, anchor: '명지초', note: '신도시 초·중학교 도보권, 학원가 형성' },
    park: { score: 90, anchor: '낙동강 하구·을숙도', note: '낙동강 하구와 을숙도 산책권, 근린공원 인접' },
    living: { score: 78, anchor: '명지국제신도시 상권', note: '신도시 상업지구·대형마트 도보권' },
  },
  'MOLIT-26440-002': {
    transit: { score: 60, anchor: '명지국제신도시', note: '도시철도 미연결 · 광역버스 중심' },
    school: { score: 82, anchor: '명지초', note: '초품아 수준 도보 거리' },
    park: { score: 88, anchor: '명지근린공원', note: '근린공원·낙동강 하구 산책권' },
    living: { score: 82, anchor: '국제신도시 상권', note: '상업지구·마트 도보권' },
  },
  'MOLIT-26440-003': {
    transit: { score: 58, anchor: '명지오션시티', note: '도시철도 미연결 · 버스·차량 이동' },
    school: { score: 84, anchor: '명호초·명호중', note: '초·중학교 도보권, 학군 안정' },
    park: { score: 90, anchor: '을숙도', note: '을숙도·낙동강 하구 철새도래지 접근' },
    living: { score: 80, anchor: '오션시티 상권', note: '생활 상권·마트 도보권' },
  },
  // ── 금정구 장전·구서(부산대·금정산 축) ──
  'MOLIT-26410-001': {
    transit: { score: 90, anchor: '부산대역(1호선)', note: '부산대역·장전역 도보권' },
    school: { score: 86, anchor: '장전초', note: '초품아, 부산대 부설학교·학원가 인접' },
    park: { score: 84, anchor: '금정산·온천천', note: '금정산 들머리와 온천천 산책로 접근' },
    living: { score: 86, anchor: '부산대 상권', note: '부산대 앞 상권·병원 도보권' },
  },
  'MOLIT-26410-002': {
    transit: { score: 86, anchor: '장전역(1호선)', note: '장전역 도보 7분' },
    school: { score: 80, anchor: '장전초', note: '초등학교 도보권' },
    park: { score: 90, anchor: '금정산', note: '금정산 자락 산책로·등산로 접근' },
    living: { score: 78, anchor: '장전 상권', note: '생활 상권 도보권' },
  },
  'MOLIT-26410-003': {
    transit: { score: 88, anchor: '구서역(1호선)', note: '구서역 도보 5분' },
    school: { score: 80, anchor: '구서초', note: '초등학교 도보권, 학원가 인접' },
    park: { score: 86, anchor: '금정산', note: '금정산 산책로 접근' },
    living: { score: 78, anchor: '구서 상권', note: '마트·병원 도보권' },
  },
  'MOLIT-26410-004': {
    transit: { score: 86, anchor: '구서역(1호선)', note: '구서역 도보 6분' },
    school: { score: 74, anchor: null, note: '초등학교 도보권, 노후 단지' },
    park: { score: 84, anchor: '금정산', note: '금정산 자락 접근' },
    living: { score: 72, anchor: '구서 상권', note: '생활 상권 도보권' },
  },
  // ── 북구 화명(낙동강·화명신도시 축) ──
  'MOLIT-26320-001': {
    transit: { score: 84, anchor: '화명역(2호선)', note: '화명역·수정역 도보권, 3호선 덕천역 환승' },
    school: { score: 88, anchor: '명덕초·화명중', note: '단지 주변 초·중학교 다수, 학원가 형성' },
    park: { score: 94, anchor: '낙동강 둔치·화명수목원', note: '낙동강 둔치·대천천·화명수목원 도보권' },
    living: { score: 86, anchor: '롯데마트 화명', note: '대형마트·병원·상권 도보권' },
  },
  'MOLIT-26320-002': {
    transit: { score: 80, anchor: '수정역(2호선)', note: '수정역·화명역 도보권' },
    school: { score: 82, anchor: null, note: '초·중학교 도보권, 대단지 학군' },
    park: { score: 92, anchor: '낙동강 둔치', note: '낙동강 둔치 산책·자전거길 접근' },
    living: { score: 82, anchor: '화명 상권', note: '마트·시장 도보권' },
  },
  'MOLIT-26320-003': {
    transit: { score: 78, anchor: '화명역(2호선)', note: '화명역 도보 10분' },
    school: { score: 84, anchor: '화잠초', note: '초등학교 도보권, 학군 양호' },
    park: { score: 90, anchor: '대천천', note: '대천천·낙동강 둔치 도보권' },
    living: { score: 80, anchor: '화명 상권', note: '생활 상권 도보권' },
  },
  'MOLIT-26320-004': {
    transit: { score: 72, anchor: '화명역(2호선)', note: '화명역 도보 14분' },
    school: { score: 68, anchor: null, note: '초등학교 도보권, 소규모 노후 단지' },
    park: { score: 84, anchor: '낙동강 둔치', note: '낙동강 둔치 접근' },
    living: { score: 66, anchor: '화명 상권', note: '생활 상권 차량 5분' },
  },
  // ── 사하 하단·당리(1호선 서부·승학산 축) ──
  'MOLIT-26380-001': {
    transit: { score: 82, anchor: '하단역(1호선)', note: '하단역 도보 8분' },
    school: { score: 78, anchor: '하단초', note: '초등학교 도보권' },
    park: { score: 86, anchor: '을숙도·낙동강', note: '을숙도·낙동강 하구 산책권' },
    living: { score: 80, anchor: '하단 상권', note: '하단오거리 상권·병원 도보권' },
  },
  'MOLIT-26380-002': {
    transit: { score: 78, anchor: '하단역(1호선)', note: '하단역 도보 10분' },
    school: { score: 74, anchor: null, note: '초등학교 도보권, 노후 대단지' },
    park: { score: 84, anchor: '을숙도', note: '을숙도·낙동강 둔치 접근' },
    living: { score: 76, anchor: '하단 상권', note: '시장·마트 도보권' },
  },
  'MOLIT-26380-003': {
    transit: { score: 80, anchor: '당리역(1호선)', note: '당리역 도보 6분' },
    school: { score: 72, anchor: null, note: '초등학교 도보권' },
    park: { score: 78, anchor: '승학산', note: '승학산 등산로 접근' },
    living: { score: 74, anchor: '당리시장', note: '전통시장·마트 도보권' },
  },
  'MOLIT-26380-004': {
    transit: { score: 76, anchor: '당리역(1호선)', note: '당리역 도보 8분' },
    school: { score: 66, anchor: null, note: '초등학교 도보권, 소규모 노후 단지' },
    park: { score: 76, anchor: '승학산', note: '승학산 자락 접근' },
    living: { score: 66, anchor: '당리시장', note: '생활 상권 차량 5분' },
  },
  // ── 기장 정관·일광(신도시·동해선 축) ──
  'MOLIT-26710-001': {
    transit: { score: 55, anchor: '정관신도시', note: '도시철도 미연결 · 광역버스 중심, 동해선 차량 15분' },
    school: { score: 84, anchor: '정관초', note: '신도시 초·중학교 도보권, 학원가 형성' },
    park: { score: 92, anchor: '정관근린공원', note: '근린공원·달음산 산책권' },
    living: { score: 80, anchor: '정관 상권', note: '신도시 상업지구·마트 도보권' },
  },
  'MOLIT-26710-002': {
    transit: { score: 55, anchor: '정관신도시', note: '도시철도 미연결 · 광역버스 중심' },
    school: { score: 82, anchor: null, note: '초·중학교 도보권' },
    park: { score: 90, anchor: '달음산', note: '달음산·근린공원 산책권' },
    living: { score: 80, anchor: '정관 상권', note: '상업지구·마트 도보권' },
  },
  'MOLIT-26710-003': {
    transit: { score: 72, anchor: '일광역(동해선)', note: '일광역 도보 10분 · 부산역 30분대' },
    school: { score: 78, anchor: null, note: '신도시 초등학교 도보권' },
    park: { score: 90, anchor: '일광해수욕장', note: '일광해수욕장·해안산책로 도보권' },
    living: { score: 76, anchor: '일광 상권', note: '생활 상권·마트 도보권' },
  },
  // ── 사상 모라(낙동강·사상역 권역) ──
  'MOLIT-26530-001': {
    transit: { score: 70, anchor: '사상역(2호선·경전철)', note: '사상역 차량 5분·버스 다수, 경전철 환승' },
    school: { score: 70, anchor: null, note: '초등학교 도보권, 노후 대단지' },
    park: { score: 80, anchor: '낙동강 자전거길', note: '낙동강 자전거길·모라근린공원 접근' },
    living: { score: 70, anchor: '모라 상권', note: '생활 상권·시장 도보권' },
  },
  'MOLIT-26530-002': {
    transit: { score: 72, anchor: '모라역', note: '도시철도·경전철 접근 차량 5분' },
    school: { score: 68, anchor: null, note: '초등학교 도보권' },
    park: { score: 78, anchor: '모라근린공원', note: '근린공원·낙동강 자전거길 접근' },
    living: { score: 70, anchor: '모라 상권', note: '생활 상권 도보권' },
  },
  // ── 동구 범일(부산역·범내골 축) ──
  'MOLIT-26170-001': {
    transit: { score: 92, anchor: '범일역(1호선)', note: '범일역·부산진역 도보권, 부산역 차량 5분' },
    school: { score: 74, anchor: null, note: '초등학교 도보권, 원도심 학군' },
    park: { score: 76, anchor: '자성대공원', note: '자성대공원·증산공원 인접' },
    living: { score: 88, anchor: '범일 상권', note: '대형마트·병원·상권 도보권' },
  },
  'MOLIT-26170-002': {
    transit: { score: 88, anchor: '범일역(1호선)', note: '범일역 도보 7분' },
    school: { score: 70, anchor: null, note: '초등학교 도보권' },
    park: { score: 74, anchor: '자성대공원', note: '자성대공원 도보권' },
    living: { score: 84, anchor: '범일 상권', note: '마트·병원 도보권' },
  },
  // ── 서구 서대신(구덕산·1호선 축) ──
  'MOLIT-26140-001': {
    transit: { score: 86, anchor: '서대신역(1호선)', note: '서대신역 도보 6분' },
    school: { score: 76, anchor: null, note: '초등학교 도보권' },
    park: { score: 90, anchor: '구덕산·구덕운동장', note: '구덕산 산책로·구덕운동장 도보권' },
    living: { score: 76, anchor: '서대신 상권', note: '생활 상권·시장 도보권' },
  },
  // ── 영도 동삼(태종대·절영해안 축) ──
  'MOLIT-26200-001': {
    transit: { score: 60, anchor: '동삼동', note: '도시철도 미연결 · 영도 순환버스 중심' },
    school: { score: 70, anchor: null, note: '초·중학교 도보권, 노후 대단지' },
    park: { score: 88, anchor: '태종대·절영해안산책로', note: '태종대·절영해안산책로 접근' },
    living: { score: 64, anchor: '동삼 상권', note: '생활 상권 도보권, 병원·마트 차량 10분' },
  },
  'MOLIT-26200-002': {
    transit: { score: 62, anchor: '동삼동', note: '도시철도 미연결 · 버스 중심' },
    school: { score: 74, anchor: null, note: '초등학교 도보권' },
    park: { score: 92, anchor: '절영해안산책로', note: '해안산책로·태종대 도보권' },
    living: { score: 70, anchor: '동삼 상권', note: '마트·병원 차량 5분' },
  },
  // ── 중구 보수·영주(원도심) ──
  'MOLIT-26110-001': {
    transit: { score: 88, anchor: '남포역(1호선)', note: '남포역·중앙역 도보권' },
    school: { score: 52, anchor: null, note: '초등학교는 도보권이나 소형·노후 위주' },
    park: { score: 62, anchor: '용두산공원', note: '용두산공원 도보권, 단지 내 녹지는 적음' },
    living: { score: 78, anchor: '남포동 상권', note: '원도심 상권·병원 도보권' },
  },
  'MOLIT-26110-002': {
    transit: { score: 84, anchor: '부산역(1호선)', note: '부산역·초량역 도보권' },
    school: { score: 58, anchor: null, note: '초등학교 도보권, 원도심 학군' },
    park: { score: 60, anchor: '영주근린공원', note: '근린공원·구봉산 산책로 접근' },
    living: { score: 72, anchor: '초량 상권', note: '시장·마트 도보권' },
  },
  // ── 서구 동대신(구덕산 자락) ──
  'MOLIT-26140-002': {
    transit: { score: 80, anchor: '동대신역(1호선)', note: '동대신역 도보 7분' },
    school: { score: 62, anchor: null, note: '초등학교 도보권, 노후 학군' },
    park: { score: 88, anchor: '구덕산', note: '구덕산 산책로·구덕운동장 접근' },
    living: { score: 66, anchor: '동대신 상권', note: '생활 상권 차량 5분' },
  },
};
