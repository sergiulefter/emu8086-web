.model tiny
.code
org 100h
start: mov dx, offset msg
mov ax, @data
ret
.data
msg db "hi$"
end start
