/** Issuer details printed on every Fatura Pró-Forma. Differs per app (Royal Express / Impala). */
export const COMPANY = {
  legalName: 'IMPALA EXPRESS-TRANSPORTES LDA',
  addressLines: ['28G3+HX4, Via Expresso', 'Belas, Angola'],
  contacts: ['+244 924 231 952', 'impalaexpress88@gmail.com'],
  nif: '5000468266',
  logo: '/invoice-logo.png' as string | null,
  logoAlt: 'Impala Express Transportes, Lda',
  seriesPrefix: 'PP 01P',
  /** Brand accent sampled from the logo, used on printed reports. */
  accent: '#c0306f',
}
