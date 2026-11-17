// /tickets endpoints (F-06 to F-13, docs/api-conventions.md §2). The routes only read the
// request and hand it to the service, which holds every rule.
import { Router } from 'express';
import type {
  ChangeStatusRequest,
  RateTicketRequest,
  CreateCommentRequest,
  CreateTicketRequest,
  SetAssigneesRequest,
  TicketListQuery,
  UpdateTicketRequest,
} from '@stubbi/shared';
import {
  changeStatusRequestSchema,
  rateTicketRequestSchema,
  createCommentRequestSchema,
  createTicketRequestSchema,
  setAssigneesRequestSchema,
  ticketListQuerySchema,
  updateTicketRequestSchema,
} from '@stubbi/shared';
import { ValidationError } from '../../lib/errors.ts';
import { parseIdParam } from '../../lib/params.ts';
import { checkUploadedFiles, receiveFiles } from '../../lib/uploads.ts';
import { requireAuth, requirePasswordChanged } from '../../middleware/require-auth.ts';
import { validate, validateQuery } from '../../middleware/validate.ts';
import * as ticketsService from './tickets.service.ts';

export const ticketsRouter = Router();

// Everyone who is logged in may call these; the service decides what each role may do.
// First "who are you?" (401), then "do you still have to set a new password?" (403).
const loggedIn = [requireAuth, requirePasswordChanged];

ticketsRouter.get(
  '/tickets',
  ...loggedIn,
  validateQuery(ticketListQuerySchema),
  async (req, res) => {
    const query = res.locals.query as TicketListQuery;
    res.status(200).json(await ticketsService.listTickets(req.auth!, query));
  },
);

ticketsRouter.post(
  '/tickets',
  ...loggedIn,
  validate(createTicketRequestSchema),
  async (req, res) => {
    const input = req.body as CreateTicketRequest;
    res.status(201).json(await ticketsService.createTicket(req.auth!, input));
  },
);

ticketsRouter.get('/tickets/:id', ...loggedIn, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Ticket');
  res.status(200).json(await ticketsService.getTicket(req.auth!, id));
});

ticketsRouter.patch(
  '/tickets/:id',
  ...loggedIn,
  validate(updateTicketRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Ticket');
    const input = req.body as UpdateTicketRequest;
    res.status(200).json(await ticketsService.updateTicket(req.auth!, id, input));
  },
);

ticketsRouter.post(
  '/tickets/:id/status',
  ...loggedIn,
  validate(changeStatusRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Ticket');
    const input = req.body as ChangeStatusRequest;
    res.status(200).json(await ticketsService.changeStatus(req.auth!, id, input));
  },
);

ticketsRouter.post(
  '/tickets/:id/rating',
  ...loggedIn,
  validate(rateTicketRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Ticket');
    const input = req.body as RateTicketRequest;
    res.status(200).json(await ticketsService.rateTicket(req.auth!, id, input));
  },
);

// Takes a ticket from a team's queue (F-24): no body, the person is the one logged in.
ticketsRouter.post('/tickets/:id/take', ...loggedIn, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Ticket');
  res.status(200).json(await ticketsService.takeTicket(req.auth!, id));
});

// PUT because the body is the complete new list of assignees, which replaces the old one.
ticketsRouter.put(
  '/tickets/:id/assignees',
  ...loggedIn,
  validate(setAssigneesRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Ticket');
    const input = req.body as SetAssigneesRequest;
    res.status(200).json(await ticketsService.setAssignees(req.auth!, id, input));
  },
);

// Comments and files arrive as a form with files (multipart/form-data), read by receiveFiles.
// It runs after the login checks, so nobody can upload anything without being logged in.
ticketsRouter.post(
  '/tickets/:id/comments',
  ...loggedIn,
  receiveFiles,
  validate(createCommentRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Ticket');
    const input = req.body as CreateCommentRequest;
    const files = checkUploadedFiles(req);
    res.status(201).json(await ticketsService.addComment(req.auth!, id, input, files));
  },
);

ticketsRouter.post('/tickets/:id/attachments', ...loggedIn, receiveFiles, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Ticket');
  const files = checkUploadedFiles(req);
  if (files.length === 0) {
    throw new ValidationError('The request contains invalid fields.', [
      { path: 'files', message: 'Choose at least one file.' },
    ]);
  }
  res.status(201).json(await ticketsService.addTicketAttachments(req.auth!, id, files));
});

ticketsRouter.delete('/tickets/:id', ...loggedIn, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Ticket');
  await ticketsService.deleteTicket(req.auth!, id);
  res.status(204).end();
});
