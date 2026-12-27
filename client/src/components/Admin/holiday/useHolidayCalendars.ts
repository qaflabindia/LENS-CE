import { useState, useEffect, useCallback } from 'react';
import api from '../../../lib/api';
import type { HolidayInput, HolidaySet, HolidaySetInput } from './holiday-types';

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function useHolidayCalendars() {
    const [holidaySets, setHolidaySets] = useState<HolidaySet[]>([]);
    const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
    const [selectedSetDetails, setSelectedSetDetails] = useState<HolidaySet | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const showSuccess = (msg: string) => {
        setSuccessMessage(msg);
        setTimeout(() => setSuccessMessage(null), 3500);
    };

    const fetchHolidaySets = useCallback(async () => {
        try {
            setIsLoading(true);
            const res = await api.get('/holiday-sets');
            const sets: HolidaySet[] = res.data.data;
            setHolidaySets(sets);
            if (sets.length > 0 && !selectedSetId) {
                setSelectedSetId(sets[0].id);
            }
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to load holiday calendars'));
        } finally {
            setIsLoading(false);
        }
    }, [selectedSetId]);

    const fetchSetDetails = useCallback(async (id: string) => {
        try {
            const res = await api.get(`/holiday-sets/${id}`);
            setSelectedSetDetails(res.data.data);
        } catch {
            setError('Failed to load calendar details');
        }
    }, []);

    useEffect(() => {
        fetchHolidaySets();
    }, [fetchHolidaySets]);

    useEffect(() => {
        if (selectedSetId) {
            fetchSetDetails(selectedSetId);
        } else {
            setSelectedSetDetails(null);
        }
    }, [selectedSetId, fetchSetDetails]);

    const createSet = async (input: HolidaySetInput & { isDefault: boolean }): Promise<boolean> => {
        setError(null);
        try {
            const res = await api.post('/holiday-sets', {
                name: input.name,
                code: input.code || undefined,
                description: input.description || undefined,
                timezone: input.timezone,
                isDefault: input.isDefault,
            });
            showSuccess(`Calendar "${input.name}" created successfully`);
            await fetchHolidaySets();
            setSelectedSetId(res.data.data.id);
            return true;
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to create calendar'));
            return false;
        }
    };

    const updateSet = async (id: string, input: HolidaySetInput): Promise<boolean> => {
        setError(null);
        try {
            const res = await api.put(`/holiday-sets/${id}`, {
                name: input.name,
                code: input.code || undefined,
                description: input.description || undefined,
                timezone: input.timezone,
            });
            showSuccess(`Calendar "${res.data.data.name}" updated successfully`);
            await fetchHolidaySets();
            await fetchSetDetails(id);
            return true;
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to update calendar'));
            return false;
        }
    };

    const deleteSet = async (id: string, name: string) => {
        if (!window.confirm(`Are you sure you want to delete the "${name}" holiday calendar?`)) {
            return;
        }
        setError(null);
        try {
            await api.delete(`/holiday-sets/${id}`);
            showSuccess(`Calendar "${name}" deleted`);
            if (selectedSetId === id) {
                setSelectedSetId(null);
            }
            await fetchHolidaySets();
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to delete calendar'));
        }
    };

    const makeDefault = async (set: HolidaySet) => {
        setError(null);
        try {
            await api.put(`/holiday-sets/${set.id}`, { isDefault: true });
            showSuccess(`"${set.name}" is now the Hub default holiday calendar`);
            await fetchHolidaySets();
            if (selectedSetId === set.id) {
                await fetchSetDetails(set.id);
            }
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to set default calendar'));
        }
    };

    const addHolidays = async (holidays: HolidayInput[], successText: string, failureText: string): Promise<boolean> => {
        if (!selectedSetId) return false;
        setError(null);
        try {
            await api.post(`/holiday-sets/${selectedSetId}/holidays`, { holidays });
            showSuccess(successText);
            await fetchSetDetails(selectedSetId);
            await fetchHolidaySets();
            return true;
        } catch (err: unknown) {
            setError(errorMessage(err, failureText));
            return false;
        }
    };

    const updateHoliday = async (holidayId: string, input: HolidayInput): Promise<boolean> => {
        if (!selectedSetId) return false;
        setError(null);
        try {
            await api.put(`/holiday-sets/${selectedSetId}/holidays/${holidayId}`, input);
            showSuccess(`Holiday "${input.name}" updated`);
            await fetchSetDetails(selectedSetId);
            return true;
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to update holiday'));
            return false;
        }
    };

    const deleteHoliday = async (holidayId: string, holidayName: string) => {
        if (!selectedSetId) return;
        setError(null);
        try {
            await api.delete(`/holiday-sets/${selectedSetId}/holidays/${holidayId}`);
            showSuccess(`Removed "${holidayName}"`);
            await fetchSetDetails(selectedSetId);
            await fetchHolidaySets();
        } catch (err: unknown) {
            setError(errorMessage(err, 'Failed to delete holiday'));
        }
    };

    return {
        holidaySets,
        selectedSetId,
        setSelectedSetId,
        selectedSetDetails,
        isLoading,
        error,
        setError,
        successMessage,
        createSet,
        updateSet,
        deleteSet,
        makeDefault,
        addHolidays,
        updateHoliday,
        deleteHoliday,
    };
}
