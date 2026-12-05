import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BackendApp } from './app/BackendApp';
import './ui/styles/index.css';
import './ui/styles/racing-theme.css';
createRoot(document.getElementById('root')!).render(<StrictMode><BackendApp /></StrictMode>);
