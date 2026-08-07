/**
 * 应用根组件：装配骨架布局与六条业务路由（DESIGN.md 2.9）。
 * Provider 栈由 main.tsx 组装，本组件不引入任何 Provider。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { AppLayout } from '@/components/AppLayout';
import BusinessContractsPage from '@/pages/BusinessContractsPage';
import DashboardPage from '@/pages/DashboardPage';
import DataManagePage from '@/pages/DataManagePage';
import FrameworkContractsPage from '@/pages/FrameworkContractsPage';
import RelationQueryPage from '@/pages/RelationQueryPage';
import RenewalTodoPage from '@/pages/RenewalTodoPage';

/** 未匹配路由的兜底页 */
function NotFoundPage(): JSX.Element {
  const navigate = useNavigate();
  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
        页面未找到
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        您访问的地址不存在，请通过左侧导航进入功能页面。
      </Typography>
      <Button variant="contained" onClick={() => navigate('/')}>
        返回仪表盘
      </Button>
    </Box>
  );
}

/** 应用根组件：布局 + 路由表 */
export default function App(): JSX.Element {
  return (
    <AppLayout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/frameworks" element={<FrameworkContractsPage />} />
        <Route path="/businesses" element={<BusinessContractsPage />} />
        <Route path="/renewals" element={<RenewalTodoPage />} />
        <Route path="/relation" element={<RelationQueryPage />} />
        <Route path="/data" element={<DataManagePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AppLayout>
  );
}
