/**
 * 全局轻提示（Snackbar）Provider。
 * 组件通过 `useToast()` 获取 `{ success, error, info, warning }` 四个方法。
 */
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import type { AlertColor } from '@mui/material/Alert';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

interface ToastApi {
  success: (msg: string) => void;
  error: (msg: string) => void;
  info: (msg: string) => void;
  warning: (msg: string) => void;
}

interface ToastState {
  open: boolean;
  message: string;
  severity: AlertColor;
}

const INITIAL_STATE: ToastState = { open: false, message: '', severity: 'success' };

const ToastContext = createContext<ToastApi | null>(null);

export interface SnackbarProviderProps {
  children: ReactNode;
}

/**
 * 挂在 Provider 栈中（ThemeProvider 之下、AppProvider 之上）。
 */
export function SnackbarProvider({ children }: SnackbarProviderProps): JSX.Element {
  const [state, setState] = useState<ToastState>(INITIAL_STATE);

  const show = useCallback((message: string, severity: AlertColor): void => {
    setState({ open: true, message, severity });
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (msg: string) => show(msg, 'success'),
      error: (msg: string) => show(msg, 'error'),
      info: (msg: string) => show(msg, 'info'),
      warning: (msg: string) => show(msg, 'warning'),
    }),
    [show],
  );

  const handleClose = useCallback((): void => {
    setState((prev) => ({ ...prev, open: false }));
  }, []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Snackbar
        open={state.open}
        autoHideDuration={3000}
        onClose={handleClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={handleClose} severity={state.severity} variant="filled" sx={{ width: '100%' }}>
          {state.message}
        </Alert>
      </Snackbar>
    </ToastContext.Provider>
  );
}

/**
 * 获取全局提示 API。必须在 `SnackbarProvider` 内使用。
 */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (ctx === null) {
    throw new Error('useToast 必须在 SnackbarProvider 内部使用');
  }
  return ctx;
}
