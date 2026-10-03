import React from 'react'
import ReactDOM from 'react-dom/client'
import {
  FluentProvider,
  webLightTheme,
} from '@fluentui/react-components'
import AdminGate from './AdminGate'
import './admin.css'

ReactDOM.createRoot(document.getElementById('admin-root')!).render(
  <React.StrictMode>
    <FluentProvider theme={webLightTheme}>
      <AdminGate />
    </FluentProvider>
  </React.StrictMode>,
)
