/**
 * KOI BENEATH THE MAPLE (#715): the picture the card copies, after "Koi Beneath the Maple" by @BeyondTheBoxCN (黑箱之外),
 * step 06 of the artist's six-step pixel art sheet. The owner adds the full credit (docs/CREDITS.md).
 *
 * The sheet came as a phone screenshot, so the art's own pixel grid is lost (its detail is finer than the screenshot).
 * The crop of step 06 (279 × 286) was box-filtered to 129 × 132, the card's picture area at one dot a pixel, and
 * snapped to 48 colours (k-means in Lab). Made once from the reference by a script outside the repo; edit the picture
 * there, not here. Inks are numbered darkest first.
 */

/** The picture's size in pixels (one card cell each). */
export const W = 129, H = 132

/** The 48 inks, darkest first. */
export const INKS: readonly string[] = ['#1c2217', '#342217', '#1f3318', '#482215', '#671f16', '#2d3f30', '#144b3a', '#8c1d1b', '#2f4c2c', '#46451b', '#5b3b29', '#4c4534', '#345b24', '#1f623e', '#1e614c', '#753f30', '#1d7456', '#b7302b', '#8c502d', '#636823', '#546946', '#70623c', '#208561', '#a6483f', '#d33929', '#706659', '#528245', '#28986f', '#4a8a74', '#976a58', '#6b8e37', '#89892d', '#cb6f31', '#54a280', '#8b9057', '#97896d', '#53b180', '#8ca73e', '#b98c5a', '#7ea963', '#87a090', '#c4918c', '#d1aa3e', '#8ecc9e', '#cbb7a3', '#c5cc4b', '#bcda8d', '#e3cd95']

/** One letter per pixel: `0`-`9`, `a`-`z`, `A`-`L` are inks 0 to 47. */
export const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKL'

/** The reference, row by row: the picture the card shows at rest. */
export const ROWS: readonly string[] = [
  '0013aa3af333331025622bpbll33a1111111000bpaf44f3aftillaa333llllltafffff3f44444f31l22yj2500002k9yjyyk22005505b9kyyy9bb000bzl99lllz5',
  '0134n744n777nn4128820bl3at44f31134iiii33innhhn7nwwwwn7n744CCiiCCw7howwwwoooohn443ljGJGyb111bl9LyvLL9111b11bzllLyylzp111lLLCCCCCLz',
  '134n7777hhhohh73588899919i44431347hwwww4447n7n44ww77n77n77nw7777n7wwwwwwooooohn74iGGJJv33laaaall99zl111a111lzlCCClza313tLLCCLLCCl',
  '13477447hhoohnna28cuvvvvBvCf33aiiwwooooo7443333in7777777777n77777wwwwwwwwooohhnnh7iGGGGGGGGjl9aa1111113a311pttzzztFt313iCCCLLLCLz',
  '1447744777hh743a02quBJBBJJGa3aCCiCwhoooohnf333ff777777777h7h7h7nwwwwwGw77hh77nwwwwwGGvvGJJJGvlb1111111aa311tFtttttFt313CLLCCCLCLz',
  '4777774744hh4101029jvjjjvv913aiiil3f47nn7444444447777777hhhhhhh7wGwwwwwhh77n44iiwwGGGGGGJJJv9111111111af333tFtFIFtFta33CLLLLLLCLl',
  '4hhhhh7733nn40019jKLli3aaa113333331333a44447hh7444777447hooohh77GGGGi4ih774i43atiCvJJJJGGGJL9111111111afa33tFtIFFFIta33CLLLLLLCLz',
  'nhooohh7433f31bbyvvlffffa331133344ni43334nhoooohn447744nhoooh74iCCwit34iiiiia11111vJJJJGGvvJv991111111ffa33aattFIFIta33CLLLLLLCLz',
  'nhooooh74a111aalyj9ffii333333133nhoowii4nhooooooh74444fnhooh7311a3i4f4474iGGj9111aLvJJJGvGJJJJja111111ffa33333aattIta33CLLLLLLCLz',
  '4hooooh79k513aa9aafff3333af3199lihooowi7ooooohooohn3a113nh74f10134n777hhhwGGG9a11aajLvlCjJJJJvLl333333fff3331111aaaaa3aCLLLLLLCLk',
  'nho77hhn9k513aa3afa3311133abb5893nhnni7hooooohhooo735550fnf1111anhhhhoooowwwCa3aaa3aClaajJvJJjjaffttfffff331111111aaa3aCLLLLLLLLz',
  'nhh434nilk013a3fi331110bbb288222bf4f334hoooww77hhhnfb5551a1000137oooooooooowwiiCiiaaaaaa9C9jvjaaiifffffff331aa111133a3aCLLLLLLCLz',
  'fnn305babb13aa3if31105pzzp2222885b1bb1fnhwwwwi4nnn4a555555000014hooooooowhhhwiwGGGiaaaaaafaalaiiiiiittfff33aaaaa3333a33iiCCLLLCLz',
  'fn735665b113ffif31000pzIII820088255555b4iwwillaatab88222220050af7hooooohi77wwwGGGGia3aaaaffffftLCiCCiiiff33afff33aaaa33fiiiiiCCLz',
  'f77na555133afiia1022299yyyj2252228665551aCia2kk9k88ddd888d6200013nhohoon43iwGGGGGGCaaaaaaafftttiiiiiiiiff33fiiffffaffff444fiiiitb',
  '4hhnf10113ffiCil22jyjjjvJJJBjk20252555529l3288kk8822cddgddd22866bnhn44nn3lCGGGGGGCylb11aaaaafffiCCCCCCiff33CCCiiiffffffff4444ffab',
  'iwh4ab101ffiCCC9jvvjj9jyvvvvyIIp50222822282222226e88kddkkdcddde51f4311f4199GGGGGGa29200111aaafffiCCCiifff33CLLCCiiIFffffffffaa330',
  'twi311b13fiCCCCjvvjj99lzyjjCzzIIIk058kqqc2222505568d82828ddddd65011005b1000yG9vGGakkc20001111aaaaffftifff34iCLCCiiiiiiiffffffffa1',
  'aii31113fiCCiCijj9j9llzzzCLIzzIIIE2k88cuDq2252288828228828ddcqc282265555550lj19vy92juj929k901111aaaffffffffiiiiiiiiiiiiCiifffffa1',
  '13t3aaaffiCiCCa99lllzzIzzIIIzIIIIp52222cuDc222cqqqcd88k8828qqjucqcc88865500p9002lb2cjjjjju99jvKz1111aafffffiiiiiCCCiCCLLLCiiifff1',
  '011aaaffftiiif155bbbpplzzzztaab0028kkk2cuuq82cqDDqq8222228cjuuBBBuucc22200bppbb99999cjjjBujuBBB9b00001ffffffiFICLLLCiiiCiiiCCiff1',
  '5bbaffffff4it10000bb1b9lllllb1008kkcqqqccDucuBucc2222028999jjjjjvBBvJvj92bb9999jvvBvjvvuBBBBBj92000001af33affffiCCCCCLLLCCCCiiifb',
  'bba33ffff3fta00000bb1l9zl99yz00552222cDqcquuuBccqc222bbb9999999yvvJJJJJvvjjyyyyvvvvBJBjj9jBBjjyvjkb501afa1111aafiiiiCLLLCCiiinifb',
  '0133fftf33ii120020bb1llLallyI0050228cccccuuuuuuuBBuc822bbb99bbbljvJJJJJBvvjyyjjjjjjyjvjjjjvvBBBByykbbbaaa1100133affiiiCCiiinnnitb',
  '133fftf33ata0002k2ppppzLzzzzI0222kyyDqqccquuuuqquuDy22bbbbbbpppp9jjBJBvvjjjjll99lllLLLLLyyyyjvujjkkbpzzpabb001aa31aafffffinnnnCLz',
  'b33tff313a10000k22bpppzIILLLzb025522kquccquuuuc2229y90bbbbbppppppzjjvjjjjvjjzppIzzzCLLLLLLzzl9cjy92bppzFpp5501ff300113aaffffiCCC9',
  'bffff333aa0002225ppppatIzCCzIIz0022228qjuBBBBBBuc22295bbbbbpppppzz9jjBvBJJBjlpzLlILLLLCzzzbpp929k925pppzpb5501af30000001aaffffiib',
  'bfnfa33az1088822bppppzzIIICIIIz0bkjc828uJBucjuBJu922229bbbbbbpzIIlljjvBBJBvj9lLLLLLLCCItpppppb25bkpb0bppbb50bpbpb50000000111aaaab',
  '1tif33tCa058888800bblppIIzzzpb2222uuDq2jBj2kjjuBBujyjjjjj999lbppzzyLyjj99999pILLLLLLLIzppppzzb0bbpb500bb00000bbbb5000000000001115',
  'btii3fti1002888k20002bpzbaab0028yqDuuuyy9002juuuuvvvvvBBBvjllpppplyLLy9bbbb1pIIlyLLylzbppppIIb0555500005000055bb005022b5500000005',
  'bfftiCCa922288cjkb0b9b1bltzz02yjjcqDBjj90029jjjjjjjjvBBBBvylbppbppzLLlbbbbbpppllzLLlzppppplIlb005bb005pb55500bpppzpb5kkk200000005',
  'bfiCiCC99ky92yyD900pbbpzzzzIb29jDj8yKyy2099j99999jvBJJJvjjj9bpppppzLzbbbbb1bbplzzzzlpppbbb999005pzp500b5522201bzzbb2225kk50000005',
  'batiiCl99jjvuujy20bbpbpIzzzIz29y9yyj9yLjjjj9999jvvBvJJJjj9jj2bppppzIp1bbb00bb99999999b25555kk005blb500bb555051ata102222kkk5000005',
  'blCCiCvyjvBvjjjjvjj9bbpzzzzzIl299j9Dy99jvvvj99jjvJJJJj9jvvyz1bbbbbpbbb00055528kyyyyyyzkk588kk825blb50bbb000bttiifa122559k255555p5',
  '9jjvvvvjvvvvvjjvJJJv9bpzzyyvvvjvjj9jj99ljjyzpb999jvBvlb9yj9b0005b8kkk85555555kkyyKyjkkk858kkk22bbbb11abb550aiinnifbbb559zl2522555',
  '9jjjjjjjjj9jvvvvJJJJJjlzzljvJJJJJJKKKyy9l9zzzp1b199jjlplLlbb005588kyyk55555588kjjBKyjkkkk88k822bbba3at92255ai7hwiibb55bbzzllk9555',
  '99jC9999029jvvJJvBJJJJjzl9jvJJJJvvvvvKKyzllpppbpb1bl99pzIb0p055588kyk82555222kyyvKBKKyjk88888225bbbtaal9220aiinniab0bbblzyllzlbb5',
  'b9CCa11l119jj9jBvvvvJJJj9lyLvjyyyjjjyjjll1bppbpppbppbb999b0555588cjyy82288828kyyyKKvvyykk888866225batIIEk82bttiia1b01bbbllllzlll5',
  'baCCf11la999299jvvvvvvJj9lzlylzzIIlllllppbbbbbpbbbbb2529922822888kyKy9888k8229yyjvvvvyyyyk888666655bbkEkkksElatab225bbbzzllllllzk',
  '0afiiijjvvvjy929jjyLLjLy9bpllllllzLLlCLzzz05bb5555kkk88kyk8888kkkjyyyy88cyy8299lyjyyyyyykk88866668ppb8826eeskkk52665552lzzlyCClzl',
  '01atiivvvvjjj90999lIIlzyl1bb9llllzzLLLLylk22525558kk888kDk8828kkykcuDqckqqc885bkkkkkkkk8888888666kEk8852226ke66256ks529llllzzzCyl',
  '291lljvJJvjvvj99b1bzzp9yy99l999lzzzyLLyl98255555228k8888c888688kkkccccc88882655888d88k88888888628kEEkbpabb555kse55658kkyyl9llllyk',
  'kj99vvvvBvBBJJJj9pbbll9ll90b222999llyyl988888828228cc888k82555588898899882866666eeessssee666655bpzEEIFtttftpzpEs666688klyllzzzyLk',
  'kjvvvjjvvjjBJJJBjlpblpbll22000229yyjj999k888882288cqjc9k82555555bbballl9988866e666ee666eesEEEEzpzzIIIfn7nnnfttzk6666sHkk999lyylyk',
  'jvBvvjyzzzljvvvvj9bpbb09bk5555kkkyyyyyyk888k88288kyDjj999b55555bbaafiiljjyqdd666666666eess6666epEsEEEtn7nnnntfta5666ss8kkkkkyyyyk',
  'cjjjjyzzzzl9jjjvvj900522k825555kkyyyyyyyk822225888cjuyl9ba11aaaaaaafflljvjjc8eeee666e6e66666eeeeeesE55paaffFIIFntt5666eek85kkkkyk',
  '29999llpzljj9jjjvy9kpkkk88288828kyyyjyyyk822565588kccj9bbbaaffff1baaap9kyyqk886666eesee6es66eeeeesEs66ekpppEEIFnnnp566666ee8kkk85',
  '222blzzpbljyjyLvLyjkkk88k8288888kyjjjjjk882226288888889b551af44fb5555588ccqcckdee666e666ss6eeeeee66666eeEEEEEEItnntp6666666eee8e5',
  '82bbpzzpbb9llyLLLjj98888888kkkkkyyyyyykk88666666e8888885551afffab888eeedddcqDqdeeeee6e666666e66e66666666eEEs65pzttzEe666666666866',
  '8bppppzpppb9zzzLy999kc88888kkcjjyyyyyyyk8666662666666625555bfffa58886eeeeddcqddeeeeeeeeeeee6eee66666666666e55655pEEE6668dd8888c86',
  '8ppppzpbpppbpIlzl99kykkk88kkqqyyyyyyyykk88255555666666666555bbbbbkksxgeee66dddeeeeeeeeeee666eeeee66666e66e6566666eee6ddqqqqquuuq8',
  'kyzpppbppzpppp9ll9lyyjk8888kccccccccccd8855bbbbb56668kd666666655kkkmgdddeeeeeeeeeeeeeeeeeeeeeeeeee666ee666666eee668cqqqqquuuBJJBc',
  'yypppbbbppbpbpblzk9yjckc888882888cddddd6655bbbbb2888kcc86666666666dddddddggeeeeeggeeeeeeeeeeeeeeeeeeeeee66e66666668quuuqquuBJJBuc',
  'kyppb1bbbbbbbbbzz99cqqcc88ese6668dddee666655bbll9lllyjqd66666666eddddddddddggggggeeeeeeeeeeeeeeeeeeeeeeeegsgee6666eqquuuuuuBJBuuc',
  '5bpbbb5552555kkEzk8kkkde6666666esee666666655kplllyyyyjcd6666eeeeddddmqdqqqqmgddddddeeeeeeeeeeeeeeeegddggmxxddddddd8cccccuuBKuuuqc',
  '55bbb00555EEk8k888888866666666666666666666668kklljjjjDddeeeeeeeeggxHHDDDDDHqqqqddxxdddgeeeeeeeeegsxgdddddccquDuqcccccuuBuuuuuqqq8',
  '0055005555555kkkk8866666666666666666666666666689ljjjccddeeeddeeeddgqDDKKKKDqqDDDDqgddgggeeeeeeeegggeegddqDuBBBuuuqcqDBBBBuuuqqqq8',
  '005555555255888yy88666666666666666666666666eeeek8kkcdddeeegddgggdddqDDKKKKDKKKKDqqgggggggeeeeeeeeddggdqKBBBBBBBuuqqcqDBBBuuuuuuqc',
  '0055522228888kjyyk866666eee666666666666666eee6668ddddeeeeggdddddddgxqqqDDqDKKKDDxmggggggggggedeeegmxgdDBJJJJBBuuucccccquDqqDDuqqc',
  '555882888888kyyyy8666666ese666666666666666ee6666ddddeggeeedddddqDAqxxddqqqqqqqqqgdddgggggggggggdgggggmDBJJJJJBBuuqqcccccy99yy9k22',
  '588888822888kyyjkke66666666666eeeeeeeeee6ee666eeedeeeeeeeedgxqqDKDqdgmmmAqqqqmggggdddddgggggggggggmmmdDJJJJJBBJBuuqqqcczIzpIItz50',
  '588kk88882288cjkkse6666666essegssEssssskkkkeeseeggggeeggeegxxxHKDqccqHDqDDqqmmggggdgddggggggggggggmmgdcqBKBBJJJBuuqqcyzFFIIIIFIb5',
  '2288kkk8258888cc86666666esEseeeeeeeeekpttFFIIEessxxmdgggeeddgdqqcqquKKKBDDDqddddddddgmmgggggeggeeggggdccccuuJJJBuqcc8IIFILLLLIIFp',
  '55888kk8888888k86666e66eeEEEssssssEzttnnhhnnFIEeggsgeedeeeeddmmddqKKKKKKKKDDHxxxmxxxxmgggggegggeeddquuBBBBuuBujccccckzIILLGGGLIFp',
  '55288885b566eeee666eeessEEEEEEk8pIFnnhhhoohnFIEdddggggdgeedddmrmxHKKDDKKKKKHHHxxxxmgggmggggggeeddqDBJJJJBBBBuuuDqqkyztFFILLLLLFFp',
  '55222bbbbb55666666eegsssEEEEzttftFnhhoooohhFIIEsddddgmdddddqDDAggmqqqqDHqqqqqqgddgggmmmgggggeeedqDBJJJJBBBBBBuuuDqcyIFFFIIILIIFFp',
  '55555bbaabb5566666eegeesEEEzfnh7nnnnhhohhhnFIEksddgdqDDDqqqKKKqddmxqqqqqqqqDDAxmmmgggggmgggggggduuuvJJJJBBuuuuuuDqcklIFFFFFIFFFtb',
  '55555bbbabbb5666eessgeeEEztnnhoh7FFFnnnnnnFppsgdgxHqqKKKKKKKKDqdgxrmAAqqqqqDHHHxmmgggggggggmgggquuuBBBBBuuuBuccccccc99pFFFFFFFFFb',
  '555555bbbbbb566eessgeeesEtnhhhohhnIIIFFFFFzkksgmAAqDKKKKKKKKDqqDxgdmxggqDDDHHqqmmgggggggggggmgdquuuuuuBuuuuBBuDqqcccckIIIFpbpIIIp',
  '5555bbb155566eeegeeee6epFnhhhohhhFIIIIIIEEkkggdddqqDKDBKKKKDuDKKKqqqqqDDDHDDHqqmmmmgggggggggggdqDuuuBBBuuuuBBuuuuDqqckkk88888kkk8',
  '555bbbab5666eeeeeeeeeeEItnhhhohhhFIIIIzEEEssxxsmxDKKKKKKKKDDDDKKKKKDDKKKKqqqHHHHAArmggggggggggddqDuBBBJJBBBBBBBBuDcccc8688ccquqqc',
  '55bbbbbb56eeeggeeeee6EIItnhhhoohhnIIIIEssesssssdqDDDDKKKKDDDDDKKKKKKKKKKDqAHAqmmmmgggggggeggggggdqquBBJJBBBBBBBBDqccccccccccquuuc',
  '6655565566eggggeegeeEIIIFhhhooohhnIIEp6e66666essgqqqqKKKKKDKDDDDKKKKKKDDDHHAqmmmgmgggggggggggggggddcqDBBBBBBBBDucccqDuuuuqqccquuc',
  '666666656eegeeeeeeeEIIIItnhhhhhh7FIEE566666666eddgmmrADDDKKKKHDqAAxxqqqqHHxmmmmmmggggggmmgggggggeeeddccccqqqqccccqDuuuuuuuDqccuDk',
  '6666eeeeeeeeeeedekIIFFFIFtnhhh7nFFEEEe6eesee6666ddgmrAAAADDDDAArrmmmmmmAHmmmmmgmmgggggggmmmggggggeeee666dddddd6ddDBBuuuuuuqccuuc8',
  '666eeee8eeeeeeedktttFnntIIFnnnFtpzEEE66ee6666666ddgmmmArmmmrrmrrrmmmggmHmrArmggggggggmmmgggggggggggeeeeeddddddddquuuuuuuuuuuBJJq2',
  'eeed66kkkeeeegdet4nnnh7FIIIFFzppEEEEEs6666666666emrmmrxdgdmmrAAAArmmggxxrrxxmmmmgggmmmmgggggggggggggggeggge6dcccuBBBBuuuuuBBBBDq8',
  '6edde6kkeeessssbf7nhhh7FIIIEp5kEEEEEEE666666666egmmmrHAgggmrAAAArrmmggxxArmmmmmmmmmmmgggggggggggggggggddggddqDDDqBBuuuuuuuuuuuDc8',
  '6eddeeeeeexEEEEf7nhhhh7FIEEEEssEEEEEEs6666666edgmmmmrAmgggmmAAAArrrmgmxmmgdmmmmmmmrmggggmggggggggggggmddcqcuuqqqcuBuuBuuuuuDDuc86',
  'eggdeeeeesEEEIt7hn7hh7tIEs6666sEEEEse6666666egmrrrrAArmgggmmAAArrrrmmxgdddgmmmrrmmmmgggmmmmggggggggggqquBBuuuuqqqcuuDDDuDKqcqccqe',
  'egggeegegsEEEzfnnnnn7nIEk6666666ess66666666egmrrrrAHArmmmmmAHHrmmrmxxxsgeeggmrHrmmmmmmgmgmmmggggggddqDBBJJBBuuuuuqcccjKyKKyyKcuqd',
  'emxAmmgggsEEEzFnnFIIFzkeeee66666666666666eegmmrrrmmrrrmmmxHHHxksxxxHHHxggxxgmrrmmmmggmmmmmmmgggggmqquuBBJJJBuuuuuqcqqjLLLLLLKuuDc',
  'sHHArrrmgmssEIIIIIIEEEeeee6666666eseee66eggmrrmrmmmmmmmggEIIIzpEHHHxmddgggAmrAmmgmmmmmmmmmmgggmmmmDuuuuuuuBBBuqqc88yKLLLJJLLLKKD8',
  'xADuDHHAmggsIIFIIIEsEEsee6666666essse66dggmrrgmmmgmrmmmsEIIzIIEEsmgmmmmmrmrAArmmrmggmmmmmmmggggmmqDBuuuuuuuBBuccc88kLLLLGGLLLLKq8',
  'smqDKKKDrmgEIFnIIEssEEEs666666eesgsse66dmmrrmmmggggmggEIFnntIEssgmgmmAAHAmrAAmmrxggggggmgggggggmmqDuBuuuuuuBuuuuqq8kyLLLLLLLLLk86',
  'dmAHDDDqmgEtnnFExgmxEEEE66666egxsssgeeedgmrmmmmxgmmskptFnnnIEEssggmrAAAxmmrmrmrrmmgggggmggggggmmmqDBBBuuuuBBBuuuuqqKLLLLLLLLLLq82',
  'dAHHAmmmgktnnIEsgmmHEEEs666666ddgssgeeedgmmmmmxArAHEFnnnnnfzEExsggmAAHAmmAArrmrmmggggmmmmmmmggggmmDDBuuBBuBBBuuuuqcqHLLLLLLLLKq88',
  'qAHAmggektnizkksxxxxEEk6666666dgggggssgdgmmmrmmrxHIIFnnnFzse6eeeedgmrHqAHHAArrrmmggmmmmmmmmmmgggggdqDuuBBBBBuuuuDcdd888yLLkcccqqd',
  'dddggggEztCyqddqqyykkke6666eeeggmxggeggmrrrArggkpttIIFFzEsde666eeggmrAAHHHAAArrmmggmmmmmmmmmmmmggggddqqquuDDDDDqddeeeeedqccqqquqc',
  'gmmggsELIyDHHqcclCtllk6eeeeggggmmrmggmrrrrrrrmktnntIIIIEede6eeeegmrAAAAAAAAArmmmmmmmmmmmmmmmmmmmgggggddddccccccddeeeeddecqDuuuuuc',
  'grrgsEEHHKKKHyliin7il866eegxmmmrrArmmmmrrrrrrspnnnFIIEEEee666eegmAAArrrmmmrmmmmmmmmmmmmggmmmmmmmmggggeeeeeeedddddeeddddgdDuuuuuuc',
  'xHAxEEEHDHKKKyihooo7f56eegxxmmrrrrmmrrrrmmmmrEtnnFIEEEEEe666exrmAAAArrmmggmmmmgggmmmmmgggmmmmmmggggggggggeeeeedddggdddgggDuuuuDDq',
  'xHHHEEHHDDKKKyliwoohfbeeegxxmmmmmmmrrrrrmmmmrxEFFIE86ess66edgmmrrrrrmmmggggmmmggggggmgggggggggggggmmmmmmmggeeggdddgddddmdDDuuDquc',
  'sxxHHHHKHAAAArd9lii4a8gggmmxxrrrrmmmmmmmmmmrrxxsk6666eeeedgmrrrrrrmmmmmmmmmmmmgggggggmmmmmmmmmrmmmmmmmmmmmmggggddddccqqqqqqqccquc',
  'sxHHHHHHArmmmgee82226gxxxmmrAAAAAxxggmmmmrrrmmmeee6eeeeedgmAHAAArmmmmrrrrrrrrrmmmmmmmmmmmmrrrrrrmrmmmmmmgmmmmmmdcqDuBBuuuqdddqDuc',
  'sxxxHHHxrmmgee6666eesxmgmmxAAAAAAxxmgggxxrrrrrmee6eeeeeeddxHHAAArmmmrrrrAAArrrrrmmgmmmmmmmmmmmmrmmmmmggggggmmmmqqDBBBBBuuqdddcuuc',
  'sssssxxmmmgeee66eegsxxgggmrArrAArrrrmmxxrrrrrrme6666eggggxHHArmmmmmmmmmrrrrrrrmmmmgmmmrmmmmmmmmmgmmmmmmmgggggmqDuuBBBuuuuqcccDuuc',
  'sxqqqqDDmgeeeddgmmgssmggmmrrrrrrrrrrmgmrrrrrrmmee6eemxxxxxArrmmmmrrrmmmmmrrrmmmmmmrrrrrrrmmmmmmgmmrrrrrmmmgggqDBuuuuuuuuucqqquuuc',
  'kqquuuBBqqdddgmrmggmmmmmmmmmrrrrrrxmggmrrrrrrmmgeegmrrmmmrrmmrrrrrrrrmmmmmmmmmmrrrrrrrrrrrrrrrmmmrrrrrrmrmmgmDBBBuuuuuuuuuuuuuuuc',
  'kquuuBBBuuqdmrrrmmmmmmgmmmmmmrrrrxggmggmmmmmmmmggmmmmmmmmmmmmrrrrrrrmmmmmmmmmrrrrrrrrrrrrrrrrrrmmmmmrrmmmmmmqKJJJBBBBBuuuuuuuuuuc',
  'kuuuuBBuuuqqqAAAxxxxxxxmgggmmmmmmgsxmgggggggmmmmgmmmrrrrrrmmmmmrmmmmmmmmmmmmmrrrrrrrrrrrrrrrrrmmmmmmmmmmmmmmqKJJJBJJJJBuuuuuuuuq8',
  'kuuuuuuBBuuuqrxxxxxxxxxxxgggggggmxHxggmrrmmggggmmrrrrrrrrrmmmmmmrrrrrrrrrmmmmmmrrrrrrrrrrrrrmmmrrrrmmmmmmmmmqBJJBBJJJJBuuuuuuuuuc',
  'cquuuuuBBBuuqqrrxxxxxxxxxxxgggmmmssgmrrrrrrrmggmrrrrrrrrrmmmmmmmrrrrrrrrrrrmmmmmmrrrrrrrrrrmgmmrrrmmrmmmmmmrrDBBBJJJJBBBuuuuuBBuk',
  'kDuuuuuuuuuuqqxmxxxxmrrxxxxmgmmmgggmxrrrrrrrmgmmmrrrrrmmmmmmmmmmmrrrrrrrrrrrmmmmmrrrrrmmrrrmmmmrrrmmmmmmmmmrrqDBBJJJBBBBuuuuuuuD8',
  'kquuuuuuuuuqqdmmmxmmmmrxxxmmgmmmmmgmmrrrmrrmmgmmrrrrmmmmmmmrrrrrrrmmrrrrrrrrmmmmmrrrrmmrrrrmgmmmrrrrrrrrrmmmrrmqDKBBuuuuuuuuDDqc6',
  'kquuuuuuuuqqddgmmgmmmmmggggmrAArmmmmmmmmmmmmmmmmmmmmmmmmmmmrrrrrrrmmmmmmmmmrrrrrrrrrAArrmmmgggmmrrrrrrrrmmmmmrrddqqqqDDDDuqqqcde6',
  'kqquuuuuuqcddggmgggggggggggmrrrmrrxxrmmmmmmrrrrrmmmmmmmmmmmmrrrmmmmmmmmmmmmrrrrrrrAAAAArrmgmmrrrrrrrrrrrmrrAAArmgdddddddddddddde6',
  'kqqqqqqqqqdggmxxxmggxxxxmggmmmmrrxxxxrrmmmrrrrrmmmmmrrrrrmmmmmmmmmmmrrrrArmmmmrrrrAAAAArmmmmrrrrrrrrrmmmrrrAAAArmmmggggdddddggmme',
  'ccccddddggggmxxxxxmxxxxxxxxggmmxxxxxxArrmmmrrmmmmmmrrrrrrrmmgmmmmmrrrAAAAArrrrrrrrAArrrrmmgmmmrrrrrrmmmmrrrrAAAArrrmrmmmggdgmrrme',
  'qcdd6eddesEsxxxxrmgmxxArmmmmgmmssmmmrrrmrrrmmmgmmmrrrrrrrrmmmmmmmrrrrrAAArrrrrrrrmrAArrmggmmmmmmmmrrmmrrrrrrAArAArrrrrrmmgggmrrme',
  'qqdeeeeeepFEssssgmmmggmmmmggdggggmmmmmrrrrrmmmmgmmrrrrrrrmmmrrrrrrrAAAAAArrrrrrrrrrrmmmrrAAAAAAHHHHAmrrrrrmrAArmrrrrrrrmmgggmmmge',
  'qqdgEEpppFFIpkEEsmrmggxxxxxxmxmggggggmrAArmmmrrrrmmmmmmmmmrrrrrrrmrrrrAAArrrrrrrrAAmgmrAAAAHHHHHxxHHArmmmmmrrArAAArrrrrrrrmmmmmg6',
  'qcdsEFFFFFFIIIIEsgmgsssssxxxsxxmssgeeggmrrmmrrrrrmmrrrrrrrrrrrrmmmmrrrrrArrrrrrAAArmxxxAAAAAHHAAxxxHHxrmmmmmAHAAAArrrrAAAAAxxxxxe',
  'dddsEFFFFFCCIIIIsegeggssssssssmmsssgdeggrmmmmmmmrrrrrrrrrrrrrmmrrrrrrrmmrArmrAAAArmAAAAAAAAAAAAAAAxxHxmmgggmAAAAArrmrxAAAAAAAHHxe',
  '6eekzIFIFCCCCCFIpEEegggssssxssmmmxsgeeggmrArrrmmrrrrrrrrrrrrrrrrrrAAArrmrArrAAAAArAAAAAAAAAAAAAHHHHHHArmmddmAAAAArmmAHHAAAAAAAxxe',
  '6kEIFFFICCGGCCFFIIEeeggggssssssxxxggeeegrrArrmmmrrrrrrrrrrrrrrrrrrrrrrrArrmrrrAAAAHHHHHAAAHHHHHKKHHHHHHxgddmAArrAArAHHAAHHAAAxxs6',
  '6EEFFFFFICCCCCFFFIEssgdggggggssxsmggggggmmrrmggmrrrrrrrrArrrrrrrrrrAAAAArrrmmrrmrxHHHHHHHHHHHHDDHHHxxxxxsddrAAxxxrmrxxAHHAAxxmge6',
  '66pFFFFFFFFFFFtFFzkqqqqqqqqqqdggggmxrrxmgmmmmgggmmrrrrrrrAAAArrrrrrrAAAArrrrrmgdgsgmmxxxxxxxxHHHHxxxxmggsxHHArmmggdmxxHHxmgggede6',
  'ed8bptFFFFFFFFtFzkquBBBBuuuBBBucdgmrrrmmgrrmggmmmmmrrrrrrrmmmmrrrrrrAAArrrrrrrmggsggggmxxHHHHAxxxmmgggggdmHArmmmmgddgxxgdddggssse',
  'dqc85pFFFFttFFFFIyuBJJJBBBuBJJJBqggmmmggggmmrAArrmmrmrrrmmmrmrrrrrrrrrrrrrrrrrmmgggggmmxHHHAxxxxmggggggmxHHAAxxxxxsesseeeggxxxxxs',
  'kqqdeEIFFFpbppzzljuBJJJJBBBJJJJBBqgggggggggmxArrrrmmmmmmmgmmmrrrrrrrrrrrrrrrrrrxHqgsgmxxxmxxxxmggdgmxxxxHHAAxxxxxxxHxeeeesxxHHHxe',
  'kqcddkbbk588668cquuBBBJBBBJJJJBBBqdgmxxxmmggmmrmmmmgmmmmmgggmmrrrrrrrrAAAAAAAHHHHxsxHHxmgggggdgdgxxxxxHHHHxxxxxxxxHHxxsgsxxHHxxxe',
  'kcccqkkkc8dddedqDuuuuuuuuBBJBBBBuDmxxxxxxxxxxmgmmgdggmmmmmmmmrrrrrrrAAAArrmmmAHHxmggdxxggggdddgxHHHHHHHHHHxxxxxxxHHHHHHsssxsssss6',
  '8qququuuqqddggdDuBBuuBBBuuuBBBBuuDmrrxxxxxxxxxsgdgmmmmmmmrrAAAArrmrrrrrmmmmggrmdmxxxxxxddeegsxxHHAHHHHHHHHHxxxxHHxxsssssxxssssss6',
  'kqquuuuuuqcggggquuuDDquuuuuBuuuuuqdmxrxxxxxxxxsmgmmrrrrmmmrrAAArmgmmmmmmmmggdmrrxxxxxxxxgeeexxxAAAAHHHHHHHHHHHHxxxssssgsxxxxssss6',
  'kquuuuuuuucddggdqDDqccuuuuuBuuuuDqgsxxxxxxxxsggggmmrrrrrmmrrrrrmmggggmmrmmggrAAxxrAxxxxxseexxxAAAxxxHHHHHHHHHHxxsssssssxHxxxssss6',
  'kquuuuuuuucdddcddcdddquuuBBBBuuDqgssxxxxxssggesxxxxxrrmggggmmmmmrxxggmmmmmrAAxxxAAxxxxsssegxxxxxxxHHHHxxxxxAHHxxssssssxHxxxxssss6',
  'kquuuuuuBucqqDqqccc6equuBBBBKDqcdessxxxxssgeessxxxxxxxxxsggggmxxxxxssgmmmxHHAxxxrrxxxssseexxxxxxHHxxxxxxxxxAAHxssssssxxHxxxssssse',
  'cquuBuuBBuuquuuuDucddcqquDuqcc666eessxssggeessssssxxxxxxxxxxgmxxxxxxsgggxxxxxxxsggmxsssgegxxxxHHxxxxxxxxxxxxxHHxxxxsxHHHxssssssse',
  'quuBBBBBccquuuuuBBuqcddddddee66eeeeggggeeessssssssxxxxxxssssxxsggmmssgggmmggggggggggeeeeegxxHHHHHxxxxxxxxxxsxHHHxsessxsxxHxssxxEs',
  'kuuBBBuccccquuuuuuuDqdeeeeeee66eeeeeeeeeessssssssxxxxsssssssssssgeggggggggggggggeegeeeeeegggsxxsxHxxxxxxssssHxsseeeseeessxHxxxEEe',
  'kqqDjcckkkkqqqqqqquDqe66eee66eeeese66666esssssssssssssssssssssssse6essseeegsssssse666666eeeeesseessssssssssEEsse666eeeeeesEsssss6',
]

/** The floor under the koi and their shadows, with the fish taken out and the shade lifted: [row, first column, letters]. */
export const FLOOR: readonly (readonly [number, number, string])[] = [
  [39, 98, 'e'], [40, 97, '666eese'], [41, 93, 'c'], [41, 95, 'kdee666e666ss6e'], [42, 93, 'qDqdeeeee6e666666e'], [43, 90, 'eddcqddeeeeeeeeeeee6ss'],
  [44, 95, 'deeeeeeeeeee666eee'], [45, 98, 'eeeeeeeeeeeeeeeee'], [46, 98, 'gHeeseeeeeeeeeeeee'], [47, 95, 's'], [47, 97, 'eeeeesseeeeeeeeeeee'], [48, 95, 'seeeeeeeeseeHeeeeeeee'],
  [49, 92, 'ssseeeeeeeeeees66eeeeegs'], [50, 97, 'eeeeeseese6eeeeess'], [51, 100, 'esseeeeeesssee'], [52, 100, 's'], [52, 105, 'eseeeeeee'], [53, 106, 'HAsseeee'],
  [54, 107, 'rr'], [54, 111, 'rrr'], [61, 39, 'mmmm'], [62, 26, 'H'], [62, 37, 'Ammgmmmmm'], [63, 25, 'mgm'],
  [63, 34, 'rAArmmrmggmmm'], [64, 24, 'gmgmmAAHAmrAAmmrxgggggg'], [65, 24, 'ggmrAAAxmmrmrmrrmmggggg'], [66, 24, 'AgmAAHAmmAArrmrmmggggmm'], [67, 23, 'ssrAxrHqAHHAArrrmmggmm'], [68, 24, 'sAgmrAAHHHAAArrmmggmm'],
  [69, 23, 'sgmrAAAAAAAAArmmmmmmm'], [70, 22, 'sAmAAArrrmmmrmmmmmmm'], [71, 22, 'mxAAAArrmmggmmmmg'], [71, 42, 'HHHH'], [72, 20, 'gmmrrrrrmmmggggmmm'], [72, 40, 'eeeeesHHA'],
  [73, 19, 'mrrrrrrmmmmmmmmmmmmeeeeeeeesrrA'], [74, 17, 'AmAHAAArmmmmrrrrrrrrsessHsseeeerr'], [75, 16, 'rrxHHAAArmmmrrrrAAArreesseeeeeeerr'], [76, 16, 'AEHHArmmmmmmmmmrrrrrrHeeeeeeeeeesx'], [77, 15, 'xxxArrmmmmrrrmmmmmrrrmmeeeeeeeees'], [78, 11, 'mrrmmmrrmmrrrrrrrrmmmmmmmmHeeeeeeesrA'],
  [79, 10, 'mmmmmmmmmmmrrrr'], [79, 26, 'eeeeHmmmmHseeeeeeesAx'], [80, 10, 'mmrrrrrrmmmmmrmeeeeeeesHHeeeeeeeesA'], [80, 60, 'm'], [81, 10, 'rrrrrrrrmmmmm'], [81, 24, 'ssseeeeeeeeeeeeees'],
  [81, 58, 'gmm'], [81, 62, 'r'], [82, 11, 'rrrrrrmmmmm'], [82, 23, 'ssseeeeeeesHsssees'], [82, 57, 'mgmmrrrrm'], [83, 11, 'rrrmmmmmmmmHsseeeeeeesHHHseerA'],
  [83, 56, 'mmmmmmmm'], [84, 11, 'rmmmmmmmrrrrHeeeeeessHAHHseer'], [84, 54, 'mmrrrrrm'], [85, 10, 'mmmmmm'], [85, 19, 'ErrrreeeeesAEHHHAsssr'], [85, 52, 'mmmrrrrrmmH'],
  [86, 9, 'mmmmmm'], [86, 19, 'mrrrHeeeeeerrAHHAsssr'], [86, 50, 'ArrmmmrrmmmmE'], [86, 64, 'A'], [87, 8, 'mmmmrrr'], [87, 18, 'EEmmmeeeeeeerAAAAAHHArA'],
  [87, 49, 'rrrmrrrmm'], [87, 59, 'sessssrAx'], [88, 7, 'mmmmrr'], [88, 14, 'rDDKKmgmseeeesssAAxEAAsAAx'], [88, 47, 'mmmmrrrrrm'], [88, 58, 'rseeessA'],
  [89, 6, 'gmmmrrrDuu'], [89, 20, 'mmessssA'], [89, 34, 'xAAx'], [89, 46, 'ggggmrAArmsrsessss'], [90, 5, 'mmgmm'], [90, 13, 'KC'],
  [90, 21, 'ceessAE'], [90, 46, 'sgeeggmrrmsseeessA'], [91, 4, 'mrrrr'], [91, 13, 'K'], [91, 22, 'essA'], [91, 45, 'sssgdeggrmmseeesEmx'],
  [92, 2, 'mmrrrr'], [92, 14, 'C'], [92, 21, 'lsss'], [92, 46, 'xsgeegesHHeesr'], [93, 3, 'mmmm'], [93, 14, 'rj'],
  [93, 20, 'icAAA'], [93, 48, 'geeeessssrA'], [94, 4, 'rr'], [94, 14, 'ssc888eAEEEx'], [94, 48, 'ssesssssrA'], [95, 13, 'seeees'],
  [95, 23, 'AxxE'], [95, 48, 'sessssssrr'], [96, 12, 'sseess'], [96, 22, 'AAAx'], [96, 47, 'seeeesAAAAE'], [97, 11, 'ssrrAxx'],
  [97, 23, 'Axx'], [97, 48, 'sessxE'], [98, 10, 'rrrAxm'], [98, 22, 'xxx'], [98, 50, 'A'], [99, 11, 'rxmmm'],
  [99, 23, 'xx'],
]

/**
 * Where a koi or its shadow may show (the water, not the banks, pads, flowers or leaf): [row, first, last]. Up the far
 * side it runs to the foot of the rocks: the dark reflections below them are water too.
 */
export const WATER: readonly (readonly [number, number, number])[] = [
  [33, 78, 89], [34, 70, 89], [35, 60, 89], [36, 60, 89], [37, 60, 97], [38, 57, 97], [38, 110, 128], [39, 50, 98], [39, 105, 128], [40, 40, 128], [41, 40, 128], [42, 40, 128],
  [43, 30, 128], [44, 30, 128], [45, 20, 128], [46, 20, 128], [47, 20, 128], [48, 20, 128], [49, 20, 128], [50, 18, 118], [51, 18, 113], [52, 18, 113], [53, 18, 113],
  [54, 17, 113], [55, 15, 104], [56, 14, 103], [57, 12, 103], [58, 10, 101], [59, 8, 101], [60, 6, 101], [61, 3, 101], [62, 0, 101], [63, 0, 98], [64, 0, 96], [65, 0, 95],
  [66, 0, 95], [67, 0, 94], [68, 0, 94], [69, 0, 94], [70, 0, 95], [71, 0, 96], [72, 0, 98], [73, 0, 100], [74, 0, 108], [75, 0, 108], [76, 0, 108], [77, 0, 107], [78, 0, 103],
  [79, 0, 100], [80, 0, 99], [81, 0, 97], [82, 0, 97], [83, 0, 96], [84, 0, 96], [85, 0, 96], [86, 0, 97], [87, 0, 98], [87, 114, 116], [88, 0, 100], [88, 112, 119], [89, 0, 15],
  [89, 20, 104], [89, 111, 119], [90, 0, 14], [90, 21, 120], [91, 0, 13], [91, 22, 120], [92, 0, 14], [92, 21, 120], [93, 0, 15], [93, 20, 114], [94, 0, 111], [95, 0, 110],
  [96, 0, 109], [97, 0, 1], [97, 8, 108], [98, 10, 108], [99, 11, 108], [100, 13, 108], [101, 13, 108], [102, 14, 108], [103, 14, 108], [104, 13, 110], [105, 12, 113],
  [105, 126, 128], [106, 11, 128], [107, 10, 128], [108, 0, 0], [108, 4, 128], [109, 0, 0], [109, 2, 128], [110, 0, 0], [110, 2, 128], [111, 0, 0], [111, 2, 8], [111, 12, 128],
  [112, 0, 0], [112, 2, 4], [112, 15, 128], [113, 0, 4], [113, 16, 128], [114, 0, 4], [114, 16, 128], [115, 0, 2], [115, 18, 128], [116, 0, 2], [116, 18, 128], [117, 0, 2],
  [117, 29, 128], [118, 0, 5], [118, 32, 128], [119, 0, 0], [119, 3, 5], [119, 33, 128], [120, 0, 0], [120, 3, 5], [120, 34, 128], [121, 0, 0], [121, 3, 5], [121, 34, 128],
  [122, 34, 128], [123, 34, 128], [124, 34, 128], [125, 34, 128], [126, 33, 128], [127, 32, 128], [128, 28, 128], [129, 21, 128], [130, 21, 128], [131, 0, 128],
]

/** The ink a koi shadow turns each ink into (about 70 percent of its light). */
export const SHADE: readonly number[] = [0, 1, 0, 1, 3, 0, 5, 4, 2, 2, 1, 0, 8, 6, 6, 3, 6, 4, 10, 9, 8, 11, 27, 15, 7, 11, 12, 13, 14, 10, 12, 19, 18, 22, 20, 25, 16, 19, 21, 26, 33, 25, 31, 28, 35, 31, 34, 35]

/** The grey version's accent: the maple's red leaves (1 bright, 2 dim) and their reflections: [row, first, last, 1 | 2]. */
export const MAPLE: readonly (readonly [number, number, number, number])[] = [
  [1, 4, 4, 1], [1, 8, 8, 1], [1, 12, 13, 1], [1, 41, 45, 1], [1, 47, 52, 1], [1, 54, 54, 1], [1, 64, 64, 1], [1, 66, 77, 1], [2, 3, 3, 1], [2, 8, 13, 1],
  [2, 34, 38, 1], [2, 43, 43, 1], [2, 45, 45, 1], [2, 48, 49, 1], [2, 52, 52, 1], [2, 55, 55, 1], [2, 58, 59, 1], [2, 64, 64, 1], [2, 66, 78, 1], [3, 8, 14, 1],
  [3, 33, 39, 1], [3, 48, 48, 1], [3, 59, 59, 1], [3, 65, 80, 1], [4, 10, 11, 1], [4, 34, 41, 1], [4, 57, 57, 1], [4, 59, 59, 1], [4, 61, 61, 1], [4, 63, 68, 1],
  [4, 70, 70, 1], [4, 73, 74, 1], [4, 77, 82, 1], [5, 10, 11, 1], [5, 38, 39, 1], [5, 56, 62, 1], [5, 64, 64, 1], [5, 66, 72, 1], [5, 75, 75, 1], [5, 80, 81, 1],
  [6, 1, 5, 1], [6, 10, 11, 1], [6, 44, 45, 1], [6, 56, 61, 1], [6, 71, 71, 1], [7, 0, 6, 1], [7, 34, 34, 1], [7, 41, 48, 1], [7, 55, 60, 1], [7, 66, 66, 1],
  [8, 0, 6, 1], [8, 32, 36, 1], [8, 40, 48, 1], [8, 55, 59, 1], [9, 1, 6, 1], [9, 33, 37, 1], [9, 40, 50, 1], [9, 56, 57, 1], [9, 66, 66, 1], [9, 70, 73, 1],
  [10, 0, 2, 1], [10, 5, 7, 1], [10, 33, 36, 1], [10, 39, 49, 1], [10, 57, 57, 1], [10, 64, 75, 1], [11, 0, 2, 1], [11, 6, 6, 1], [11, 39, 44, 1], [11, 47, 50, 1],
  [11, 65, 76, 1], [12, 1, 2, 1], [12, 39, 44, 1], [12, 47, 49, 1], [12, 64, 76, 1], [12, 78, 78, 1], [13, 1, 1, 1], [13, 41, 42, 1], [13, 65, 71, 1], [13, 75, 77, 1],
  [14, 3, 3, 1], [14, 65, 71, 1], [14, 75, 75, 1], [15, 1, 3, 1], [15, 65, 67, 1], [15, 70, 71, 1], [16, 1, 2, 1], [17, 1, 1, 1], [43, 102, 102, 1], [43, 104, 106, 1],
  [44, 102, 102, 1], [44, 104, 107, 1], [45, 111, 111, 1], [46, 111, 113, 1], [47, 112, 113, 1], [63, 38, 43, 1], [64, 35, 43, 1], [65, 34, 42, 1], [66, 29, 30, 1], [66, 32, 42, 1],
  [67, 27, 31, 1], [67, 36, 41, 1], [68, 26, 33, 1], [69, 25, 32, 1], [70, 25, 32, 1], [71, 25, 33, 1], [72, 25, 33, 1], [73, 25, 31, 1], [74, 26, 29, 1], [74, 31, 31, 1],
  [75, 21, 22, 1], [75, 27, 29, 1], [76, 18, 21, 1], [77, 18, 21, 1], [78, 17, 21, 1], [79, 16, 17, 1], [79, 19, 20, 1], [80, 15, 19, 1], [80, 21, 21, 1], [81, 15, 16, 1],
  [84, 14, 14, 1], [84, 57, 58, 1], [85, 12, 13, 1], [85, 56, 58, 1], [86, 11, 12, 1], [86, 53, 57, 1], [87, 10, 10, 1], [87, 53, 55, 1], [89, 48, 49, 1], [90, 15, 19, 1],
  [90, 47, 49, 1], [91, 14, 20, 1], [91, 47, 48, 1], [92, 15, 20, 1], [93, 17, 19, 1], [0, 8, 8, 2], [0, 42, 42, 2], [0, 45, 45, 2], [0, 48, 48, 2], [0, 50, 50, 2],
  [0, 65, 69, 2], [0, 71, 71, 2], [0, 77, 77, 2], [1, 5, 5, 2], [1, 9, 11, 2], [1, 28, 28, 2], [1, 34, 37, 2], [1, 40, 40, 2], [1, 46, 46, 2], [1, 53, 53, 2],
  [1, 55, 55, 2], [1, 60, 61, 2], [1, 65, 65, 2], [2, 4, 7, 2], [2, 14, 14, 2], [2, 25, 25, 2], [2, 33, 33, 2], [2, 42, 42, 2], [2, 44, 44, 2], [2, 50, 51, 2],
  [2, 53, 54, 2], [2, 56, 57, 2], [2, 60, 63, 2], [2, 65, 65, 2], [2, 79, 79, 2], [2, 81, 81, 2], [3, 3, 4, 2], [3, 7, 7, 2], [3, 27, 27, 2], [3, 31, 32, 2],
  [3, 40, 40, 2], [3, 47, 47, 2], [3, 49, 58, 2], [3, 60, 64, 2], [3, 81, 82, 2], [4, 3, 4, 2], [4, 7, 9, 2], [4, 12, 12, 2], [4, 32, 32, 2], [4, 42, 42, 2],
  [4, 46, 56, 2], [4, 58, 58, 2], [4, 60, 60, 2], [4, 62, 62, 2], [4, 71, 72, 2], [4, 75, 76, 2], [5, 1, 5, 2], [5, 7, 7, 2], [5, 30, 32, 2], [5, 35, 35, 2],
  [5, 37, 37, 2], [5, 40, 40, 2], [5, 49, 55, 2], [5, 63, 63, 2], [5, 73, 74, 2], [5, 78, 79, 2], [5, 103, 103, 2], [6, 6, 7, 2], [6, 21, 21, 2], [6, 43, 43, 2],
  [6, 46, 46, 2], [6, 50, 52, 2], [6, 55, 55, 2], [6, 62, 63, 2], [6, 68, 68, 2], [6, 70, 70, 2], [6, 72, 73, 2], [6, 75, 75, 2], [6, 80, 80, 2], [6, 103, 103, 2],
  [7, 7, 7, 2], [7, 11, 11, 2], [7, 20, 23, 2], [7, 35, 35, 2], [7, 51, 52, 2], [7, 61, 61, 2], [7, 63, 63, 2], [7, 67, 67, 2], [7, 71, 75, 2], [7, 102, 103, 2],
  [8, 7, 7, 2], [8, 19, 22, 2], [8, 37, 38, 2], [8, 49, 49, 2], [8, 54, 54, 2], [8, 60, 60, 2], [8, 66, 66, 2], [8, 68, 68, 2], [8, 71, 71, 2], [8, 73, 73, 2],
  [8, 102, 103, 2], [9, 7, 7, 2], [9, 18, 20, 2], [9, 26, 26, 2], [9, 32, 32, 2], [9, 38, 39, 2], [9, 58, 58, 2], [9, 60, 60, 2], [9, 67, 69, 2], [9, 102, 103, 2],
  [10, 3, 4, 2], [10, 17, 17, 2], [10, 37, 38, 2], [10, 50, 50, 2], [10, 56, 56, 2], [10, 58, 58, 2], [10, 96, 97, 2], [10, 100, 103, 2], [11, 7, 7, 2], [11, 15, 16, 2],
  [11, 33, 33, 2], [11, 35, 35, 2], [11, 45, 46, 2], [11, 51, 51, 2], [11, 64, 64, 2], [11, 77, 78, 2], [11, 80, 81, 2], [12, 0, 0, 2], [12, 15, 16, 2], [12, 38, 38, 2],
  [12, 45, 45, 2], [12, 77, 77, 2], [12, 82, 82, 2], [12, 89, 89, 2], [12, 94, 95, 2], [13, 0, 0, 2], [13, 2, 2, 2], [13, 12, 15, 2], [13, 40, 40, 2], [13, 43, 43, 2],
  [13, 63, 64, 2], [13, 72, 74, 2], [13, 82, 82, 2], [13, 89, 93, 2], [14, 0, 2, 2], [14, 12, 14, 2], [14, 42, 42, 2], [14, 74, 74, 2], [14, 90, 91, 2], [14, 95, 95, 2],
  [15, 4, 4, 2], [15, 10, 12, 2], [15, 14, 14, 2], [15, 92, 95, 2], [16, 0, 0, 2], [16, 9, 11, 2], [16, 65, 65, 2], [16, 70, 70, 2], [16, 93, 95, 2], [17, 2, 2, 2],
  [17, 9, 10, 2], [18, 1, 2, 2], [18, 8, 9, 2], [18, 12, 12, 2], [18, 14, 14, 2], [19, 7, 9, 2], [19, 11, 11, 2], [20, 6, 8, 2], [20, 10, 13, 2], [21, 4, 9, 2],
  [21, 11, 11, 2], [22, 5, 8, 2], [22, 10, 10, 2], [43, 103, 103, 2], [44, 68, 69, 2], [44, 103, 103, 2], [45, 67, 68, 2], [46, 60, 63, 2], [47, 60, 63, 2], [48, 60, 62, 2],
  [49, 60, 62, 2], [66, 31, 31, 2], [67, 32, 32, 2], [73, 32, 32, 2], [74, 30, 30, 2], [76, 17, 17, 2], [76, 22, 22, 2], [77, 17, 17, 2], [77, 22, 22, 2], [78, 16, 16, 2],
  [78, 22, 22, 2], [79, 15, 15, 2], [79, 18, 18, 2], [79, 21, 21, 2], [80, 20, 20, 2],
]

/** The koi's red inks, for the grey version's accent: 1 bright, 2 dim (ink index: tone). */
export const KOI_RED: Readonly<Record<number, 1 | 2>> = { 4: 2, 7: 2, 17: 1, 23: 1, 24: 1 }

/** A koi at rest: its cells as [row, first, last] runs, head and tail (pixels), and its shadow's offset on the floor. */
export interface KoiArt { cells: readonly (readonly [number, number, number])[]; head: readonly [number, number]; tail: readonly [number, number]; shadow: readonly [number, number] }
export const KOI: readonly KoiArt[] = [
  // the big one, heading up and right
  { head: [46, 63], tail: [8, 89], shadow: [3, 10], cells: [
    [61, 39, 42], [62, 26, 26], [62, 37, 45], [63, 25, 27], [63, 34, 46], [64, 24, 46], [65, 24, 46], [66, 24, 46], [67, 23, 44], [68, 24, 44], [69, 23, 43], [70, 22, 41],
    [71, 21, 38], [72, 20, 37], [73, 19, 37], [74, 17, 36], [75, 16, 36], [76, 16, 36], [77, 15, 37], [78, 11, 36], [79, 10, 24], [79, 31, 34], [80, 10, 24], [81, 10, 22],
    [82, 11, 21], [83, 11, 21], [84, 11, 22], [85, 10, 15], [85, 20, 23], [86, 9, 14], [86, 19, 22], [87, 8, 14], [87, 20, 22], [88, 7, 12], [88, 19, 21], [89, 6, 12],
    [89, 20, 21], [90, 5, 9], [91, 4, 8], [92, 2, 7], [93, 3, 6], [94, 4, 5],
  ] },
  // the small one, heading down and left
  { head: [46, 90], tail: [63, 83], shadow: [2, 5], cells: [
    [80, 60, 60], [81, 58, 60], [81, 62, 62], [82, 57, 65], [83, 56, 63], [84, 54, 61], [85, 52, 61], [86, 50, 61], [87, 49, 57], [88, 47, 56], [89, 46, 55], [90, 46, 55],
    [91, 45, 55], [92, 46, 51], [93, 48, 48],
  ] },
  // the far one by the deck, heading right
  { head: [115, 48], tail: [90, 43], shadow: [2, 6], cells: [
    [39, 98, 98], [40, 97, 103], [41, 93, 93], [41, 95, 109], [42, 93, 110], [43, 90, 111], [44, 95, 112], [45, 98, 114], [46, 98, 98], [46, 103, 115], [47, 104, 115], [48, 105, 106],
    [48, 109, 115], [49, 110, 115],
  ] },
]
