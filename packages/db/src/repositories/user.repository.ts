import { prisma } from '../client.js';

export const findRegistrationUserByEmail = (email: string) =>
    prisma.user.findUnique({
        where: { email },
        select: { id: true },
    });

export const createRegisteredUser = (data: { name: string; email: string; password: string }) =>
    prisma.user.create({
        data: {
            name: data.name,
            email: data.email,
            password: data.password,
            isEmailVerified: false,
        },
        select: {
            id: true,
            name: true,
            email: true,
            createdAt: true,
            updatedAt: true,
            isEmailVerified: true,
        },
    });

export const findLoginUserByEmail = (email: string) =>
    prisma.user.findUnique({
        where: { email },
    });

export const findGoogleUserByEmail = (email: string) =>
    prisma.user.findUnique({
        where: { email },
        select: {
            id: true,
            email: true,
            name: true,
            createdAt: true,
            googleId: true,
            avatar: true,
            isEmailVerified: true,
        },
    });

export const createGoogleUser = (data: {
    email: string;
    name: string;
    avatar: string;
    googleId: string;
}) =>
    prisma.user.create({
        data: {
            email: data.email,
            name: data.name,
            avatar: data.avatar,
            googleId: data.googleId,
            isEmailVerified: true,
        },
        select: {
            id: true,
            email: true,
            name: true,
            createdAt: true,
            googleId: true,
            avatar: true,
            isEmailVerified: true,
        },
    });

export const linkGoogleAccount = (id: string, data: { googleId: string; avatar: string | null }) =>
    prisma.user.update({
        where: { id },
        data: {
            googleId: data.googleId,
            avatar: data.avatar,
            isEmailVerified: true,
        },
        select: {
            id: true,
            email: true,
            name: true,
            createdAt: true,
            googleId: true,
            avatar: true,
            isEmailVerified: true,
        },
    });

export const findAuthUserById = (id: string) =>
    prisma.user.findUnique({
        where: { id },
        select: { id: true, email: true },
    });

export const findUserForVerification = (id: string) =>
    prisma.user.findUnique({
        where: { id },
        select: {
            id: true,
            email: true,
            updatedAt: true,
            isEmailVerified: true,
        },
    });

export const markEmailVerified = (id: string) =>
    prisma.user.update({
        where: { id },
        data: { isEmailVerified: true },
    });

export const findUserForPasswordResetRequest = (email: string) =>
    prisma.user.findUnique({
        where: { email },
        select: {
            id: true,
            email: true,
            password: true,
            updatedAt: true,
        },
    });

export const findUserForPasswordResetConfirm = (id: string) =>
    prisma.user.findUnique({
        where: { id },
        select: {
            id: true,
            email: true,
            updatedAt: true,
            password: true,
        },
    });

export const replacePassword = (id: string, password: string) =>
    prisma.user.update({
        where: { id },
        data: { password },
    });
