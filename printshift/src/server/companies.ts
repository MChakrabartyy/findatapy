/** Company numbers checked against data.sec.gov on 2026-12-26. */
export const COMPANIES: Record<string, { name: string; cik: number }> = {
  AAPL: { name: 'Apple', cik: 320193 }, MSFT: { name: 'Microsoft', cik: 789019 }, AMZN: { name: 'Amazon', cik: 1018724 },
  GOOGL: { name: 'Alphabet', cik: 1652044 }, META: { name: 'Meta', cik: 1326801 }, NVDA: { name: 'Nvidia', cik: 1045810 },
  TSLA: { name: 'Tesla', cik: 1318605 }, WMT: { name: 'Walmart', cik: 104169 }, JPM: { name: 'JPMorgan Chase', cik: 19617 },
  V: { name: 'Visa', cik: 1403161 }, MA: { name: 'Mastercard', cik: 1141391 }, PG: { name: 'Procter & Gamble', cik: 80424 },
  JNJ: { name: 'Johnson & Johnson', cik: 200406 }, HD: { name: 'Home Depot', cik: 354950 }, KO: { name: 'Coca-Cola', cik: 21344 },
  PEP: { name: 'PepsiCo', cik: 77476 }, COST: { name: 'Costco', cik: 909832 }, DIS: { name: 'Disney', cik: 1744489 },
  NFLX: { name: 'Netflix', cik: 1065280 }, ADBE: { name: 'Adobe', cik: 796343 }, CRM: { name: 'Salesforce', cik: 1108524 },
  INTC: { name: 'Intel', cik: 50863 }, AMD: { name: 'AMD', cik: 2488 }, CSCO: { name: 'Cisco', cik: 858877 },
  ORCL: { name: 'Oracle', cik: 1341439 }, IBM: { name: 'IBM', cik: 51143 }, GE: { name: 'GE Aerospace', cik: 40545 },
  BA: { name: 'Boeing', cik: 12927 }, CAT: { name: 'Caterpillar', cik: 18230 }, MCD: { name: "McDonald's", cik: 63908 },
  NKE: { name: 'Nike', cik: 320187 }, SBUX: { name: 'Starbucks', cik: 829224 }, T: { name: 'AT&T', cik: 732717 },
  VZ: { name: 'Verizon', cik: 732712 }, PFE: { name: 'Pfizer', cik: 78003 }, MRK: { name: 'Merck', cik: 310158 },
  ABBV: { name: 'AbbVie', cik: 1551152 }, UNH: { name: 'UnitedHealth', cik: 731766 }, CVX: { name: 'Chevron', cik: 93410 },
  KHC: { name: 'Kraft Heinz', cik: 1637459 }, CMG: { name: 'Chipotle', cik: 1058090 }, LRCX: { name: 'Lam Research', cik: 707549 },
  AVGO: { name: 'Broadcom', cik: 1730168 }, SHW: { name: 'Sherwin-Williams', cik: 89800 }, TSCO: { name: 'Tractor Supply', cik: 916365 },
};

export interface Measure { name: string; tag: string; unit: 'USD' | 'USD/shares' | 'shares'; instant: boolean }
export const MEASURES: Record<string, Measure> = {
  'diluted-eps': { name: 'Diluted earnings per share', tag: 'EarningsPerShareDiluted', unit: 'USD/shares', instant: false },
  'basic-eps': { name: 'Basic earnings per share', tag: 'EarningsPerShareBasic', unit: 'USD/shares', instant: false },
  'net-income': { name: 'Net income', tag: 'NetIncomeLoss', unit: 'USD', instant: false },
  'operating-income': { name: 'Operating income', tag: 'OperatingIncomeLoss', unit: 'USD', instant: false },
  'diluted-shares': { name: 'Diluted shares', tag: 'WeightedAverageNumberOfDilutedSharesOutstanding', unit: 'shares', instant: false },
  'dividends-per-share': { name: 'Dividends declared per share', tag: 'CommonStockDividendsPerShareDeclared', unit: 'USD/shares', instant: false },
  'total-assets': { name: 'Total assets', tag: 'Assets', unit: 'USD', instant: true },
  equity: { name: "Shareholders' equity", tag: 'StockholdersEquity', unit: 'USD', instant: true },
};
