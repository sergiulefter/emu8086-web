.model small
org 100h
.data
a db 1
.code
s: mov al, a
mov ax, @data
ret
end s
