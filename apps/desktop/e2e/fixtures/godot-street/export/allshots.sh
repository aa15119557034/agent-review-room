#!/bin/bash
cd "$(dirname "$0")"
for h in 14 17.3 21; do for v in art-a-street lab-shops lab-back lab-garden; do ./shot.sh $v $h clear $v-$h; done; done
./shot.sh art-a-street 14 downpour art-a-street-rain; ./shot.sh lab-garden 14 downpour lab-garden-rain
./shot.sh art-a-street 14 blizzard art-a-street-snow; ./shot.sh art-a-street 14 mist art-a-street-fog
echo ALLDONE
