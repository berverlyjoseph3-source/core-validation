import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Leads from './Leads';
import { useLeadsStore } from '../../store/leads.store';

const fetchAll = vi.fn(async () => undefined);
const addLead = vi.fn();
const convertToContact = vi.fn();
const deleteLead = vi.fn(async () => undefined);

const lead = { id: 'l1', name: 'Lee Lead', email: 'lee@globex.io', company: 'Globex', source: 'referral', status: 'new', score: 80, conversionProbability: 40, createdAt: new Date() };

function setStore(over: Record<string, unknown> = {}) {
  useLeadsStore.setState({
    leads: [], filters: { searchQuery: '' }, sortKey: 'score', sortDir: 'desc', selectedIds: [], isLoading: false, error: null,
    fetchAll, addLead, convertToContact, deleteLead,
    ...over,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  setStore();
});

describe('Leads page', () => {
  it('loads on open and shows an honest empty state, not sample data', () => {
    render(<Leads />);
    expect(fetchAll).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/No leads yet/)).toBeTruthy();
    expect(screen.queryByText(/sample data/i)).toBeNull();
  });

  it('shows the error when loading fails', () => {
    setStore({ error: 'Network down' });
    render(<Leads />);
    expect(screen.getByRole('alert').textContent).toBe('Network down');
  });

  it('adds a lead through the dialog', async () => {
    addLead.mockResolvedValue({ ...lead });
    render(<Leads />);
    fireEvent.click(screen.getByText('Add Lead'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New Lead' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@x.co' } });
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'event' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add lead' }));
    await waitFor(() => expect(addLead).toHaveBeenCalledWith({ name: 'New Lead', email: 'new@x.co', company: '', source: 'event' }));
  });

  it('shows the reason when a lead is rejected and keeps the dialog open', async () => {
    addLead.mockImplementation(async () => {
      useLeadsStore.setState({ error: 'Validation failed' } as never);
      return null;
    });
    render(<Leads />);
    fireEvent.click(screen.getByText('Add Lead'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'X' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add lead' }));
    expect((await screen.findAllByText('Validation failed')).length).toBeGreaterThan(0);
    expect(screen.getByRole('dialog', { name: 'Add lead' })).toBeTruthy();
  });

  it('confirms a conversion only after the server succeeded', async () => {
    setStore({ leads: [lead] });
    convertToContact.mockResolvedValue(true);
    render(<Leads />);
    fireEvent.click(screen.getByText('Convert'));
    await waitFor(() => expect(convertToContact).toHaveBeenCalledWith('l1'));
  });

  it('shows no confirmation when the conversion fails', async () => {
    setStore({ leads: [lead] });
    convertToContact.mockResolvedValue(false);
    render(<Leads />);
    fireEvent.click(screen.getByText('Convert'));
    await waitFor(() => expect(convertToContact).toHaveBeenCalledWith('l1'));
    expect(screen.queryByText('Converted!')).toBeNull();
  });
});
