// Daily King James Version verse, chosen for the day: SA public holidays, the Christian year
// (Easter, Pentecost, Advent, Christmas), Mother's and Father's Day, her birthday, pay day,
// month end, Sundays and Mondays; otherwise a steady daily rotation. Built in, so it works
// offline and costs nothing. KJV text is in the public domain.

// ---- dates -------------------------------------------------------------------------------
export function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, month - 1, day)
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const nthWeekday = (y, m, weekday, n) => { const d = new Date(y, m, 1); const off = (weekday - d.getDay() + 7) % 7; return new Date(y, m, 1 + off + (n - 1) * 7) }

/** SA public holidays (a Sunday holiday moves to Monday). Returns { 'YYYY-MM-DD': name }. */
export function saPublicHolidays(y) {
  const fixed = [['01-01', "New Year's Day"], ['03-21', 'Human Rights Day'], ['04-27', 'Freedom Day'], ['05-01', "Workers' Day"], ['06-16', 'Youth Day'],
    ['08-09', "National Women's Day"], ['09-24', 'Heritage Day'], ['12-16', 'Day of Reconciliation'], ['12-25', 'Christmas Day'], ['12-26', 'Day of Goodwill']]
  const out = {}
  for (const [md, name] of fixed) {
    const d = new Date(`${y}-${md}T00:00:00`)
    out[iso(d)] = name
    if (d.getDay() === 0) out[iso(addDays(d, 1))] = `${name} (observed)`
  }
  const e = easterSunday(y)
  out[iso(addDays(e, -2))] = 'Good Friday'
  out[iso(addDays(e, 1))] = 'Family Day'
  return out
}

export function isWorkingDay(d) {
  return d.getDay() !== 0 && d.getDay() !== 6 && !saPublicHolidays(d.getFullYear())[iso(d)]
}

/** Pay date for a month: rule 'day:25' or 'last', moved earlier past weekends/holidays (matches the server). */
export function payDate(year, month, rule = 'day:25') {
  const last = new Date(year, month + 1, 0)
  const m = /^day:(\d+)$/.exec(rule)
  let d = m ? new Date(year, month, Math.min(Number(m[1]), last.getDate())) : last
  while (!isWorkingDay(d)) d = addDays(d, -1)
  return d
}

/** Christian and family occasions (not public holidays) for a year. */
function occasions(y) {
  const e = easterSunday(y)
  const advent1 = (() => { const xmas = new Date(y, 11, 25); return addDays(xmas, -((xmas.getDay() || 7) + 21)) })()
  return {
    [iso(addDays(e, -7))]: 'Palm Sunday',
    [iso(addDays(e, -3))]: 'Maundy Thursday',
    [iso(e)]: 'Easter Sunday',
    [iso(addDays(e, 39))]: 'Ascension Day',
    [iso(addDays(e, 49))]: 'Pentecost Sunday',
    [iso(nthWeekday(y, 4, 0, 2))]: "Mother's Day",
    [iso(nthWeekday(y, 5, 0, 3))]: "Father's Day",
    [iso(advent1)]: 'First Sunday of Advent',
    [`${y}-02-14`]: "Valentine's Day",
    [`${y}-07-18`]: 'Mandela Day',
    [`${y}-06-01`]: 'First day of winter',
    [`${y}-09-01`]: 'First day of spring',
    [`${y}-12-24`]: 'Christmas Eve',
    [`${y}-12-31`]: "New Year's Eve",
  }
}

// ---- verses ------------------------------------------------------------------------------
const V = (ref, text) => ({ ref, text })

const SPECIAL = {
  "New Year's Day": [V('Lamentations 3:22–23', "It is of the LORD's mercies that we are not consumed, because his compassions fail not. They are new every morning: great is thy faithfulness."),
    V('Isaiah 43:19', 'Behold, I will do a new thing; now it shall spring forth; shall ye not know it? I will even make a way in the wilderness, and rivers in the desert.')],
  "Valentine's Day": [V('1 Corinthians 13:4', 'Charity suffereth long, and is kind; charity envieth not; charity vaunteth not itself, is not puffed up,')],
  'Human Rights Day': [V('Micah 6:8', 'He hath shewed thee, O man, what is good; and what doth the LORD require of thee, but to do justly, and to love mercy, and to walk humbly with thy God?')],
  'Palm Sunday': [V('Matthew 21:9', 'And the multitudes that went before, and that followed, cried, saying, Hosanna to the Son of David: Blessed is he that cometh in the name of the Lord; Hosanna in the highest.')],
  'Maundy Thursday': [V('John 13:34', 'A new commandment I give unto you, That ye love one another; as I have loved you, that ye also love one another.')],
  'Good Friday': [V('Isaiah 53:5', 'But he was wounded for our transgressions, he was bruised for our iniquities: the chastisement of our peace was upon him; and with his stripes we are healed.'),
    V('John 3:16', 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.')],
  'Easter Sunday': [V('Matthew 28:6', 'He is not here: for he is risen, as he said. Come, see the place where the Lord lay.')],
  'Family Day': [V('Joshua 24:15', 'And if it seem evil unto you to serve the LORD, choose you this day whom ye will serve; whether the gods which your fathers served that were on the other side of the flood, or the gods of the Amorites, in whose land ye dwell: but as for me and my house, we will serve the LORD.'),
    V('Psalm 133:1', 'Behold, how good and how pleasant it is for brethren to dwell together in unity!')],
  'Freedom Day': [V('Galatians 5:1', 'Stand fast therefore in the liberty wherewith Christ hath made us free, and be not entangled again with the yoke of bondage.'),
    V('John 8:36', 'If the Son therefore shall make you free, ye shall be free indeed.')],
  "Workers' Day": [V('Colossians 3:23', 'And whatsoever ye do, do it heartily, as to the Lord, and not unto men;')],
  "Mother's Day": [V('Proverbs 31:28', 'Her children arise up, and call her blessed; her husband also, and he praiseth her.')],
  'Ascension Day': [V('Acts 1:11', 'Which also said, Ye men of Galilee, why stand ye gazing up into heaven? this same Jesus, which is taken up from you into heaven, shall so come in like manner as ye have seen him go into heaven.')],
  'Pentecost Sunday': [V('Acts 2:4', 'And they were all filled with the Holy Ghost, and began to speak with other tongues, as the Spirit gave them utterance.')],
  'First day of winter': [V('Genesis 8:22', 'While the earth remaineth, seedtime and harvest, and cold and heat, and summer and winter, and day and night shall not cease.')],
  'Youth Day': [V('1 Timothy 4:12', 'Let no man despise thy youth; but be thou an example of the believers, in word, in conversation, in charity, in spirit, in faith, in purity.')],
  "Father's Day": [V('Proverbs 20:7', 'The just man walketh in his integrity: his children are blessed after him.')],
  'Mandela Day': [V('Galatians 6:9', 'And let us not be weary in well doing: for in due season we shall reap, if we faint not.')],
  "National Women's Day": [V('Proverbs 31:25', 'Strength and honour are her clothing; and she shall rejoice in time to come.'),
    V('Proverbs 31:30', 'Favour is deceitful, and beauty is vain: but a woman that feareth the LORD, she shall be praised.')],
  'First day of spring': [V('Song of Solomon 2:11–12', 'For, lo, the winter is past, the rain is over and gone; The flowers appear on the earth; the time of the singing of birds is come, and the voice of the turtle is heard in our land;')],
  'Heritage Day': [V('Psalm 16:6', 'The lines are fallen unto me in pleasant places; yea, I have a goodly heritage.')],
  'First Sunday of Advent': [V('Isaiah 9:2', 'The people that walked in darkness have seen a great light: they that dwell in the land of the shadow of death, upon them hath the light shined.')],
  'Day of Reconciliation': [V('2 Corinthians 5:18', 'And all things are of God, who hath reconciled us to himself by Jesus Christ, and hath given to us the ministry of reconciliation;'),
    V('Matthew 5:9', 'Blessed are the peacemakers: for they shall be called the children of God.')],
  'Christmas Eve': [V('Matthew 1:23', 'Behold, a virgin shall be with child, and shall bring forth a son, and they shall call his name Emmanuel, which being interpreted is, God with us.')],
  'Christmas Day': [V('Luke 2:11', 'For unto you is born this day in the city of David a Saviour, which is Christ the Lord.'),
    V('Isaiah 9:6', 'For unto us a child is born, unto us a son is given: and the government shall be upon his shoulder: and his name shall be called Wonderful, Counsellor, The mighty God, The everlasting Father, The Prince of Peace.')],
  'Day of Goodwill': [V('Luke 2:14', 'Glory to God in the highest, and on earth peace, good will toward men.')],
  "New Year's Eve": [V('Psalm 90:12', 'So teach us to number our days, that we may apply our hearts unto wisdom.')],
  Birthday: [V('Psalm 139:14', 'I will praise thee; for I am fearfully and wonderfully made: marvellous are thy works; and that my soul knoweth right well.'),
    V('Numbers 6:24–26', 'The LORD bless thee, and keep thee: The LORD make his face shine upon thee, and be gracious unto thee: The LORD lift up his countenance upon thee, and give thee peace.')],
  'Pay day': [V('Proverbs 3:27', 'Withhold not good from them to whom it is due, when it is in the power of thine hand to do it.'),
    V('Leviticus 19:13', 'Thou shalt not defraud thy neighbour, neither rob him: the wages of him that is hired shall not abide with thee all night until the morning.'),
    V('Philippians 4:19', 'But my God shall supply all your need according to his riches in glory by Christ Jesus.')],
  'Month end': [V('Proverbs 27:23', 'Be thou diligent to know the state of thy flocks, and look well to thy herds.'),
    V('Ecclesiastes 3:1', 'To every thing there is a season, and a time to every purpose under the heaven:')],
  'First of the month': [V('Psalm 90:17', 'And let the beauty of the LORD our God be upon us: and establish thou the work of our hands upon us; yea, the work of our hands establish thou it.'),
    V('Proverbs 16:3', 'Commit thy works unto the LORD, and thy thoughts shall be established.')],
  Sunday: [V('Psalm 118:24', 'This is the day which the LORD hath made; we will rejoice and be glad in it.'),
    V('Psalm 100:4', 'Enter into his gates with thanksgiving, and into his courts with praise: be thankful unto him, and bless his name.'),
    V('Psalm 122:1', 'I was glad when they said unto me, Let us go into the house of the LORD.')],
  Monday: [V('Proverbs 16:3', 'Commit thy works unto the LORD, and thy thoughts shall be established.'),
    V('Ecclesiastes 9:10', 'Whatsoever thy hand findeth to do, do it with thy might; for there is no work, nor device, nor knowledge, nor wisdom, in the grave, whither thou goest.'),
    V('Psalm 143:8', 'Cause me to hear thy lovingkindness in the morning; for in thee do I trust: cause me to know the way wherein I should walk; for I lift up my soul unto thee.')],
}
SPECIAL["New Year's Day (observed)"] = SPECIAL["New Year's Day"]

// Everyday verses, several chosen for running a business, hiring and leading people.
const DAILY = [
  V('Psalm 23:1', 'The LORD is my shepherd; I shall not want.'),
  V('Proverbs 3:5–6', 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.'),
  V('Philippians 4:13', 'I can do all things through Christ which strengtheneth me.'),
  V('Jeremiah 29:11', 'For I know the thoughts that I think toward you, saith the LORD, thoughts of peace, and not of evil, to give you an expected end.'),
  V('Isaiah 40:31', 'But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint.'),
  V('Romans 8:28', 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.'),
  V('Joshua 1:9', 'Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest.'),
  V('Psalm 46:1', 'God is our refuge and strength, a very present help in trouble.'),
  V('Proverbs 11:1', 'A false balance is abomination to the LORD: but a just weight is his delight.'),
  V('Matthew 6:33', 'But seek ye first the kingdom of God, and his righteousness; and all these things shall be added unto you.'),
  V('Matthew 11:28', 'Come unto me, all ye that labour and are heavy laden, and I will give you rest.'),
  V('John 14:27', 'Peace I leave with you, my peace I give unto you: not as the world giveth, give I unto you. Let not your heart be troubled, neither let it be afraid.'),
  V('Psalm 121:1–2', 'I will lift up mine eyes unto the hills, from whence cometh my help. My help cometh from the LORD, which made heaven and earth.'),
  V('Proverbs 12:22', 'Lying lips are abomination to the LORD: but they that deal truly are his delight.'),
  V('Psalm 37:5', 'Commit thy way unto the LORD; trust also in him; and he shall bring it to pass.'),
  V('Proverbs 16:9', "A man's heart deviseth his way: but the LORD directeth his steps."),
  V('Proverbs 22:1', 'A good name is rather to be chosen than great riches, and loving favour rather than silver and gold.'),
  V('Proverbs 15:1', 'A soft answer turneth away wrath: but grievous words stir up anger.'),
  V('1 Samuel 16:7', 'But the LORD said unto Samuel, Look not on his countenance, or on the height of his stature; because I have refused him: for the LORD seeth not as man seeth; for man looketh on the outward appearance, but the LORD looketh on the heart.'),
  V('Proverbs 27:17', 'Iron sharpeneth iron; so a man sharpeneth the countenance of his friend.'),
  V('Luke 16:10', 'He that is faithful in that which is least is faithful also in much: and he that is unjust in the least is unjust also in much.'),
  V('Isaiah 41:10', 'Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness.'),
  V('Isaiah 26:3', 'Thou wilt keep him in perfect peace, whose mind is stayed on thee: because he trusteth in thee.'),
  V('Proverbs 10:4', 'He becometh poor that dealeth with a slack hand: but the hand of the diligent maketh rich.'),
  V('Deuteronomy 31:6', 'Be strong and of a good courage, fear not, nor be afraid of them: for the LORD thy God, he it is that doth go with thee; he will not fail thee, nor forsake thee.'),
  V('Psalm 19:14', 'Let the words of my mouth, and the meditation of my heart, be acceptable in thy sight, O LORD, my strength, and my redeemer.'),
  V('Psalm 27:1', 'The LORD is my light and my salvation; whom shall I fear? the LORD is the strength of my life; of whom shall I be afraid?'),
  V('Proverbs 21:5', 'The thoughts of the diligent tend only to plenteousness; but of every one that is hasty only to want.'),
  V('Psalm 34:8', 'O taste and see that the LORD is good: blessed is the man that trusteth in him.'),
  V('Psalm 55:22', 'Cast thy burden upon the LORD, and he shall sustain thee: he shall never suffer the righteous to be moved.'),
  V('Proverbs 24:3', 'Through wisdom is an house builded; and by understanding it is established:'),
  V('Psalm 91:1', 'He that dwelleth in the secret place of the most High shall abide under the shadow of the Almighty.'),
  V('Psalm 103:2', 'Bless the LORD, O my soul, and forget not all his benefits:'),
  V('Psalm 119:105', 'Thy word is a lamp unto my feet, and a light unto my path.'),
  V('Proverbs 18:10', 'The name of the LORD is a strong tower: the righteous runneth into it, and is safe.'),
  V('Psalm 127:1', 'Except the LORD build the house, they labour in vain that build it: except the LORD keep the city, the watchman waketh but in vain.'),
  V('Psalm 145:18', 'The LORD is nigh unto all them that call upon him, to all that call upon him in truth.'),
  V('Psalm 30:5', 'For his anger endureth but a moment; in his favour is life: weeping may endure for a night, but joy cometh in the morning.'),
  V('Proverbs 17:17', 'A friend loveth at all times, and a brother is born for adversity.'),
  V('Matthew 5:16', 'Let your light so shine before men, that they may see your good works, and glorify your Father which is in heaven.'),
  V('Matthew 7:7', 'Ask, and it shall be given you; seek, and ye shall find; knock, and it shall be opened unto you:'),
  V('Matthew 7:12', 'Therefore all things whatsoever ye would that men should do to you, do ye even so to them: for this is the law and the prophets.'),
  V('Luke 6:38', 'Give, and it shall be given unto you; good measure, pressed down, and shaken together, and running over, shall men give into your bosom. For with the same measure that ye mete withal it shall be measured to you again.'),
  V('Proverbs 11:25', 'The liberal soul shall be made fat: and he that watereth shall be watered also himself.'),
  V('John 15:5', 'I am the vine, ye are the branches: He that abideth in me, and I in him, the same bringeth forth much fruit: for without me ye can do nothing.'),
  V('Romans 12:2', 'And be not conformed to this world: but be ye transformed by the renewing of your mind, that ye may prove what is that good, and acceptable, and perfect, will of God.'),
  V('Romans 12:12', 'Rejoicing in hope; patient in tribulation; continuing instant in prayer;'),
  V('Romans 15:13', 'Now the God of hope fill you with all joy and peace in believing, that ye may abound in hope, through the power of the Holy Ghost.'),
  V('1 Corinthians 15:58', 'Therefore, my beloved brethren, be ye stedfast, unmoveable, always abounding in the work of the Lord, forasmuch as ye know that your labour is not in vain in the Lord.'),
  V('2 Corinthians 5:7', '(For we walk by faith, not by sight:)'),
  V('2 Corinthians 12:9', 'And he said unto me, My grace is sufficient for thee: for my strength is made perfect in weakness. Most gladly therefore will I rather glory in my infirmities, that the power of Christ may rest upon me.'),
  V('Galatians 6:2', "Bear ye one another's burdens, and so fulfil the law of Christ."),
  V('Ephesians 4:32', "And be ye kind one to another, tenderhearted, forgiving one another, even as God for Christ's sake hath forgiven you."),
  V('Philippians 4:6', 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.'),
  V('Philippians 4:7', 'And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.'),
  V('Colossians 3:17', 'And whatsoever ye do in word or deed, do all in the name of the Lord Jesus, giving thanks to God and the Father by him.'),
  V('1 Thessalonians 5:16–18', 'Rejoice evermore. Pray without ceasing. In every thing give thanks: for this is the will of God in Christ Jesus concerning you.'),
  V('2 Timothy 1:7', 'For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind.'),
  V('Hebrews 11:1', 'Now faith is the substance of things hoped for, the evidence of things not seen.'),
  V('Hebrews 13:5', 'Let your conversation be without covetousness; and be content with such things as ye have: for he hath said, I will never leave thee, nor forsake thee.'),
  V('Hebrews 13:8', 'Jesus Christ the same yesterday, and to day, and for ever.'),
  V('James 1:5', 'If any of you lack wisdom, let him ask of God, that giveth to all men liberally, and upbraideth not; and it shall be given him.'),
  V('James 1:17', 'Every good gift and every perfect gift is from above, and cometh down from the Father of lights, with whom is no variableness, neither shadow of turning.'),
  V('1 Peter 5:7', 'Casting all your care upon him; for he careth for you.'),
  V('1 John 4:19', 'We love him, because he first loved us.'),
  V('Nahum 1:7', 'The LORD is good, a strong hold in the day of trouble; and he knoweth them that trust in him.'),
  V('Zephaniah 3:17', 'The LORD thy God in the midst of thee is mighty; he will save, he will rejoice over thee with joy; he will rest in his love, he will joy over thee with singing.'),
  V('Habakkuk 2:3', 'For the vision is yet for an appointed time, but at the end it shall speak, and not lie: though it tarry, wait for it; because it will surely come, it will not tarry.'),
  V('Nehemiah 8:10', 'Then he said unto them, Go your way, eat the fat, and drink the sweet, and send portions unto them for whom nothing is prepared: for this day is holy unto our Lord: neither be ye sorry; for the joy of the LORD is your strength.'),
  V('Micah 7:7', 'Therefore I will look unto the LORD; I will wait for the God of my salvation: my God will hear me.'),
  V('Exodus 14:14', 'The LORD shall fight for you, and ye shall hold your peace.'),
  V('Proverbs 13:11', 'Wealth gotten by vanity shall be diminished: but he that gathereth by labour shall increase.'),
  V('Psalm 1:3', 'And he shall be like a tree planted by the rivers of water, that bringeth forth his fruit in his season; his leaf also shall not wither; and whatsoever he doeth shall prosper.'),
  V('Psalm 32:8', 'I will instruct thee and teach thee in the way which thou shalt go: I will guide thee with mine eye.'),
  V('Psalm 16:11', 'Thou wilt shew me the path of life: in thy presence is fulness of joy; at thy right hand there are pleasures for evermore.'),
  V('Lamentations 3:25', 'The LORD is good unto them that wait for him, to the soul that seeketh him.'),
  V('Isaiah 30:21', 'And thine ears shall hear a word behind thee, saying, This is the way, walk ye in it, when ye turn to the right hand, and when ye turn to the left.'),
  V('Psalm 37:4', 'Delight thyself also in the LORD; and he shall give thee the desires of thine heart.'),
  V('Psalm 46:10', 'Be still, and know that I am God: I will be exalted among the heathen, I will be exalted in the earth.'),
  V('Matthew 5:14', 'Ye are the light of the world. A city that is set on an hill cannot be hid.'),
  V('Proverbs 24:27', 'Prepare thy work without, and make it fit for thyself in the field; and afterwards build thine house.'),
]

const dayOfYear = (d) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5)

/**
 * Today's verse and why it was chosen.
 * @param {Date} date
 * @param {{ birthday?: string, payRule?: string }} opts  birthday as 'MM-DD'
 * @returns {{ ref: string, text: string, reason: string }}
 */
export function verseFor(date = new Date(), opts = {}) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const key = iso(d)
  const y = d.getFullYear()
  const pick = (list, reason) => ({ ...list[(y + dayOfYear(d)) % list.length], reason })

  if (opts.birthday && key.slice(5) === opts.birthday) return pick(SPECIAL.Birthday, 'Happy birthday')
  const hol = saPublicHolidays(y)[key]
  if (hol) return pick(SPECIAL[hol] || SPECIAL[hol.replace(' (observed)', '')] || DAILY, hol)
  const occ = occasions(y)[key]
  if (occ) return pick(SPECIAL[occ], occ)
  const pd = payDate(y, d.getMonth(), opts.payRule || 'day:25')
  if (iso(pd) === key) return pick(SPECIAL['Pay day'], 'Pay day')
  const last = new Date(y, d.getMonth() + 1, 0)
  if (d.getDate() === last.getDate()) return pick(SPECIAL['Month end'], 'Month end: report day')
  if (d.getDate() === 1) return pick(SPECIAL['First of the month'], 'A new month')
  // Advent and Christmas season: the Sundays before Christmas.
  if (d.getDay() === 0) return pick(SPECIAL.Sunday, "The Lord's day")
  if (d.getDay() === 1) return pick(SPECIAL.Monday, 'A new week')
  return { ...DAILY[(dayOfYear(d) + y * 7) % DAILY.length], reason: 'Verse of the day' }
}

/** Holidays and occasions for the calendar widget. */
export function specialDays(y) {
  return { holidays: saPublicHolidays(y), occasions: occasions(y) }
}
