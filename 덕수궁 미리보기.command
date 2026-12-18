#!/bin/zsh
cd -- "${0:A:h}" || exit 1
print '덕수궁 미리보기: http://localhost:8010/'
print '브라우저에서 위 주소를 여세요. 이 창을 켜 두세요.'
print '종료: Control+C'
python3 tools/serve.py . 8010
result=$?
if (( result != 0 && result != 130 )); then
  print '실행하지 못했습니다. 이미 실행 중이면 http://localhost:8010/ 을 열어보세요.'
  read '?이 창을 닫으려면 Enter를 누르세요.'
fi
exit $result
