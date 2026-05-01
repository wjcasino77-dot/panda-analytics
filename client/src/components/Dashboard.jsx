import { useState } from 'react';
import useRetentionData from '../hooks/useRetentionData';
import LoadingState from './LoadingState';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import ScrapeControls from './ScrapeControls';
import SummaryCards from './SummaryCards';
import RetentionChart from './RetentionChart';
import RetentionTable from './RetentionTable';
import PushStatus from './PushStatus';
import PushManager from './PushManager';

export default function Dashboard() {
  const [showPush, setShowPush] = useState(false);

  const {
    data,
    loading,
    error,
    scraping,
    backendOnline,
    scrapeStatus,
    triggerScrape,
    refetch,
  } = useRetentionData();

  const lastRunSuccess = scrapeStatus?.lastRunSuccess;

  if (showPush) {
    return (
      <div className="container">
        <PushManager onBack={() => setShowPush(false)} />
      </div>
    );
  }

  return (
    <div className="container">
      <div className="header">
        <h1>Panda Analytics</h1>
        <div className="header-actions">
          <ScrapeControls
            scraping={scraping}
            scrapeStatus={scrapeStatus}
            lastRunSuccess={lastRunSuccess}
            onTrigger={triggerScrape}
          />
        </div>
      </div>

      <PushStatus onNavigate={() => setShowPush(true)} />

      {loading && !data ? (
        <LoadingState />
      ) : error && !backendOnline ? (
        <ErrorState backendOnline={false} onRetry={refetch} />
      ) : error ? (
        <ErrorState error={error} backendOnline={true} onRetry={refetch} />
      ) : !data ? (
        <EmptyState onScrape={triggerScrape} scraping={scraping} />
      ) : (
        <>
          <SummaryCards cohorts={data.cohorts} />
          <RetentionChart cohorts={data.cohorts} />
          <RetentionTable cohorts={data.cohorts} />
        </>
      )}
    </div>
  );
}
