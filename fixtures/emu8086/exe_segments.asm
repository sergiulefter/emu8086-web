code segment para public 'code'
assume cs:code, ds:data
main proc far
push ds
xor ax, ax
push ax
mov ax, data
mov ds, ax
call sub1
ret
main endp
sub1 proc near
ret
sub1 endp
code ends
data segment para public 'data'
a db 1
data ends
sseg segment para stack 'stack'
dw 64 dup(?)
sseg ends
end main
