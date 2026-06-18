'use strict'

exports.domainToASCII = function (domain) {
  if (typeof domain !== 'string' || !domain) return ''
  try {
    return new URL('http://' + domain).hostname
  } catch {
    return ''
  }
}

exports.domainToUnicode = function (domain) {
  if (typeof domain !== 'string' || !domain) return ''
  try {
    return new URL('http://' + domain).hostname
  } catch {
    return ''
  }
}
