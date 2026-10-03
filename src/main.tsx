import React from 'react'
import ReactDOM from 'react-dom/client'
import {
  FluentProvider,
  webDarkTheme,
  webLightTheme,
} from '@fluentui/react-components'
import App from './App'
import './index.css'

function useOfficeTheme() {
  const [isDark, setIsDark] = React.useState(
    window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  )

  React.useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => setIsDark(event.matches)
    media.addEventListener?.('change', handleChange)
    return () => media.removeEventListener?.('change', handleChange)
  }, [])

  return isDark ? webDarkTheme : webLightTheme
}

function Root() {
  const theme = useOfficeTheme()

  return (
    <FluentProvider theme={theme}>
      <App />
    </FluentProvider>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)
