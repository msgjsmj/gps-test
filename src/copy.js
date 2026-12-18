// Every string a visitor sees, per language (preview-only tools stay Korean). A key added to one language must be added to all
// (test/copy.test.mjs checks), so no screen silently falls back to Korean.

export const languageCopy = {
  ko: {
    brand: '덕수궁 쉬운 안내', map: '덕수궁 지도', locate: '내 위치', headingUp: '내가 보는 방향을 지도 위쪽으로',
    locationIntro: '건물에 가까워지면 이야기가 화면에 나타나요. 한 번 열린 이야기는 지도에서 다시 눌러 읽을 수 있어요.',
    mapOnly: '지도만 보기',
    museum: '국립현대미술관 덕수궁', settings: '체험 설정',
    languageFlag: '🇰🇷', languageName: '한국어', nearby: '가까이 가면 사진과 설명을 볼 수 있어요.',
    photo: '사진', loadingPhoto: '사진을 불러오는 중이에요.', noPhoto: '사진을 불러오지 못했어요.', retryPhoto: '사진 다시 불러오기',
    denied: '위치를 허용하면 내 위치와 가까운 건물 안내를 볼 수 있어요.',
    noFix: '위치를 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.',
    tryHere: '이 건물 앞에 가상으로 이동', loadError: '안내를 불러오지 못했어요. 새로고침해 주세요.',
    storyTitle: '덕수궁 이야기', closeSelection: '건물 선택 닫기', heritageCredit: '궁능유적본부',
    supportButton: '응원하기', supportTitle: '커피 한 잔 사 주실래요?',
    supportBody: '덕수궁 쉬운 안내는 무료로 운영돼요. 둘러보는 데 도움이 되셨다면, 작은 응원이 안내를 이어 가는 힘이 돼요.',
    tierCoffee: '커피 한 잔', tierCoffeePrice: '하트 1개, 3,000원', tierBagel: '커피와 베이글', tierBagelPrice: '하트 3개, 9,000원',
    tierMeal: '든든한 한 끼', tierMealPrice: '하트 6개, 18,000원', supportHow: '다음 화면(크티)에서 하트 개수를 골라 주세요.',
    supportAction: '크티에서 응원하기', supportFeedback: '피드백으로 응원하기', closeDialog: '닫기',
    supportNote: '즐겁게 둘러보셨나요? 커피 한 잔으로 응원해 주세요.', supportOpen: '응원하기',
    readMore: '자세히 보기', collapseGuide: '건물 안내 줄이기', collapseStory: '덕수궁 이야기 줄이기',
  },
  en: {
    brand: 'Deoksugung Easy Guide', map: 'Deoksugung Palace map', locate: 'My location', headingUp: 'Turn the map to the way I face',
    locationIntro: 'A story appears when you get close to a building. You can tap it on the map to read it again.',
    mapOnly: 'View map only',
    museum: 'MMCA Deoksugung', settings: 'Preview settings',
    languageFlag: '🇬🇧', languageName: 'English', nearby: 'Get closer to see photos and read the guide.',
    photo: 'Photo', loadingPhoto: 'Loading photo…', noPhoto: 'The photo could not be loaded.', retryPhoto: 'Reload photo',
    denied: 'Allow location access to see where you are and get guides to nearby buildings.',
    noFix: 'Finding your location. Try again in a moment.',
    tryHere: 'Try walking up to this building', loadError: 'The guide could not load. Please refresh.',
    storyTitle: 'The Story of Deoksugung', closeSelection: 'Close building selection',
    heritageCredit: 'Royal Palaces and Tombs Center',
    supportButton: 'Buy me a coffee', supportTitle: 'Buy me a coffee?',
    supportBody: 'Deoksugung Easy Guide is free to use. If it made your visit better, a small thank-you helps keep it going.',
    tierCoffee: 'A coffee', tierCoffeePrice: '1 heart, $3', tierBagel: 'A coffee and a bagel', tierBagelPrice: '3 hearts, $9',
    tierMeal: 'A proper meal', tierMealPrice: '6 hearts, $18', supportHow: 'On the next page (CTEE), choose the number of hearts.',
    supportAction: 'Support on CTEE', supportFeedback: 'Send feedback instead', closeDialog: 'Close',
    supportNote: 'Enjoyed your visit? Buy me a coffee.', supportOpen: 'Buy me a coffee',
    readMore: 'Read more', collapseGuide: 'Collapse building guide', collapseStory: 'Collapse the story',
  },
};

// The location prompt: [title, message, button] per stage.
export const locationCopy = {
  ko: {
    intro: ['발길 가는 대로 둘러보세요', '가까이 있는 건물의 이야기를 보여드리기 위해 현재 위치가 필요해요.', '시작하기'],
    pending: ['현재 위치를 확인하고 있어요', '잠시만 기다려 주세요.'],
    failed: ['현재 위치를 찾지 못했어요', '하늘이 트인 곳에서 다시 시도해 보세요.', '위치 다시 확인하기'],
    denied: ['위치 사용이 꺼져 있어요', '브라우저의 사이트 설정에서 위치를 허용한 뒤 다시 시도해 주세요.', '위치 다시 확인하기'],
  },
  en: {
    intro: ['Explore at your own pace', 'Use your current location to see stories about nearby buildings.', 'Start'],
    pending: ['Finding your location', 'This may take a moment.'],
    failed: ['We couldn’t find your location', 'Try again somewhere with a clearer view of the sky.', 'Try again'],
    denied: ['Location access is off', 'Allow location access in your browser’s site settings, then try again.', 'Try again'],
  },
};
