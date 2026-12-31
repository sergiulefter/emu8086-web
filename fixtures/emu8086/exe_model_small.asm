.model small
.stack 100h
.code
s: mov ax, @data
mov ds, ax
lea dx, m
mov ah, 9
int 21h
.exit
.data
m db "hi$"
end s
