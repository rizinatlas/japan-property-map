from nifty_rental_collect import *
rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+'/robots.txt').splitlines())
u=BASE+'/rent/ct_mansion/tokyo/search/'
if rp.can_fetch(AGENT,u):
    body=get(u);print('Excluded',len(prefilter(body,'tokyo')))
    soup=BeautifulSoup(body,'html.parser')
    for tr in soup.select('tbody.click-area tr')[:6]:print('ROW',str(tr)[:6000])
