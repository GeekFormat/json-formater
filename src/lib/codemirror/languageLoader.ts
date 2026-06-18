type LanguageExt = any

const languageExtPromiseCache = new Map<string, Promise<LanguageExt | null>>()

function normalizeLangKey(langKey?: string): string {
  const key = (langKey || '').toLowerCase().trim()
  if (!key) return ''

  switch (key) {
    case 'js':
      return 'javascript'
    case 'ts':
      return 'typescript'
    case 'yml':
      return 'yaml'
    case 'py':
      return 'python'
    case 'c++':
      return 'cpp'
    default:
      return key
  }
}

async function loadLanguageExtension(key: string): Promise<LanguageExt | null> {
  switch (key) {
    case 'javascript': {
      const { javascript } = await import('@codemirror/lang-javascript')
      return javascript()
    }
    case 'typescript': {
      const { javascript } = await import('@codemirror/lang-javascript')
      return javascript({ typescript: true })
    }
    case 'jsx': {
      const { javascript } = await import('@codemirror/lang-javascript')
      return javascript({ jsx: true })
    }
    case 'tsx': {
      const { javascript } = await import('@codemirror/lang-javascript')
      return javascript({ typescript: true, jsx: true })
    }
    case 'json': {
      const { json } = await import('@codemirror/lang-json')
      return json()
    }
    case 'yaml': {
      const { yaml } = await import('@codemirror/lang-yaml')
      return yaml()
    }
    case 'xml': {
      const { xml } = await import('@codemirror/lang-xml')
      return xml()
    }
    case 'html': {
      const { html } = await import('@codemirror/lang-html')
      return html()
    }
    case 'css': {
      const { css } = await import('@codemirror/lang-css')
      return css()
    }
    case 'java':
    case 'kotlin': {
      const { java } = await import('@codemirror/lang-java')
      return java()
    }
    case 'cpp':
    case 'csharp': {
      const { cpp } = await import('@codemirror/lang-cpp')
      return cpp()
    }
    case 'go': {
      const { go } = await import('@codemirror/lang-go')
      return go()
    }
    case 'python': {
      const { python } = await import('@codemirror/lang-python')
      return python()
    }
    case 'php': {
      const { php } = await import('@codemirror/lang-php')
      return php()
    }
    case 'rust': {
      const { rust } = await import('@codemirror/lang-rust')
      return rust()
    }
    case 'sql': {
      const { sql } = await import('@codemirror/lang-sql')
      return sql()
    }
    case 'mysql': {
      const { sql, MySQL } = await import('@codemirror/lang-sql')
      return sql({ dialect: MySQL })
    }
    case 'swift': {
      const [{ StreamLanguage }, { swift }] = await Promise.all([
        import('@codemirror/language'),
        import('@codemirror/legacy-modes/mode/swift'),
      ])
      return StreamLanguage.define(swift)
    }
    default:
      return null
  }
}

export async function loadCodeMirrorLanguageExtension(langKey?: string): Promise<LanguageExt | null> {
  const normalized = normalizeLangKey(langKey)
  if (!normalized) return null

  const cached = languageExtPromiseCache.get(normalized)
  if (cached) return cached

  const task = loadLanguageExtension(normalized).catch((err) => {
    console.error('[CodeMirror] language extension load failed:', normalized, err)
    return null
  })
  languageExtPromiseCache.set(normalized, task)
  return task
}

