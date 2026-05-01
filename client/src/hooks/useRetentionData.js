import { useState, useEffect, useCallback } from 'react';
import { getRetentionData, triggerScrape, getScrapeStatus, getApiStatus } from '../api/client';

export default function useRetentionData() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [scraping, setScraping] = useState(false);
  const [backendOnline, setBackendOnline] = useState(true);
  const [scrapeStatus, setScrapeStatus] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getRetentionData();
      setData(result);
    } catch (err) {
      if (err.status === 404) {
        setData(null);
        setError(null);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const checkBackend = useCallback(async () => {
    try {
      await getApiStatus();
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }
  }, []);

  const fetchScrapeStatus = useCallback(async () => {
    try {
      const status = await getScrapeStatus();
      setScrapeStatus(status);
    } catch {
      // ignore
    }
  }, []);

  const handleTriggerScrape = useCallback(async () => {
    setScraping(true);
    setError(null);
    try {
      await triggerScrape({ headless: true });
      await fetchScrapeStatus();
      await fetchData();
    } catch (err) {
      setError(err);
    } finally {
      setScraping(false);
    }
  }, [fetchData, fetchScrapeStatus]);

  useEffect(() => {
    checkBackend().then(() => fetchData());
    fetchScrapeStatus();
  }, []);

  return {
    data,
    loading,
    error,
    scraping,
    backendOnline,
    scrapeStatus,
    triggerScrape: handleTriggerScrape,
    refetch: fetchData,
  };
}
